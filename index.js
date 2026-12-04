import express from "express";
import { MongoClient,ObjectId } from 'mongodb';
import cors from 'cors'
import "dotenv/config";
import { createRemoteJWKSet, jwtVerify } from "jose";

const app = express();

const port = process.env.PORT || 8000;

const client = new MongoClient(process.env.MONGODB_URI);
export async function connectToMongoDB() {
  try {
    await client.connect();
    console.log("You successfully connected to MongoDB!");
    return client;
  } catch (err) {
    console.dir(err);
  }
}

app.use(cors())
app.use(express.json())


const mongoClient = await connectToMongoDB()
const db = mongoClient.db("survive");
const eventsCollection = db.collection("events");

const participantsCollection = db.collection("eventParticipants");
//duplicate join
await participantsCollection.createIndex(
  { eventId: 1, userEmail: 1 },
  { unique: true }
);
//jwt
const verifyToken = async (req, res, next) => {
  const authHeader = req.headers.authorization;

  if (!authHeader) {
    return res.status(401).send({ msg: "Unauthorized!" });
  }

  const token = authHeader.split(" ")[1];

  if (!token) {
    return res.status(401).send({ msg: "Unauthorized!" });
  }

  const JWKS = createRemoteJWKSet(
    new URL(`${process.env.CLIENT_URL}/api/auth/jwks`),
  );

  try {
    const { payload } = await jwtVerify(token, JWKS);
    req.user = payload;
    next();
  } catch (error) {
    return res.status(500).send({ msg: "Server Error!" });
  }
};


////http://localhost:8000/upcoming-events
app.get("/upcoming-events", async (req, res) => {
  try {
    const today = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Dhaka",
    }).format(new Date());

    const result = await eventsCollection
      .find({
        eventDate: { $gte: today },
      })
      .sort({ eventDate: 1 })
      .toArray();

    res.status(200).send({
      success: true,
      count: result.length,
      events: result,
    });
  } catch (error) {
    console.error(error);

    res.status(500).send({
      message: "Failed to fetch upcoming events!",
    });
  }
});


// Recent 6 Upcoming Events (Home Page)
app.get("/recent-upcoming-events", async (req, res) => {
  try {
    const today = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Dhaka",
    }).format(new Date());

    const result = await eventsCollection
      .find({
        eventDate: { $gte: today },
      })
      .sort({ eventDate: 1 })
      .limit(6)
      .toArray();

    res.status(200).send({
      success: true,
      count: result.length,
      events: result,
    });

  } catch (error) {
    console.error(error);

    res.status(500).send({
      message: "Failed to fetch recent upcoming events!",
    });
  }
});


//single id of any event
app.get("/event/:id",verifyToken, async (req, res) => {
  try {
    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return res.status(400).send({
        message: "Invalid event ID!",
      });
    }

    const event = await eventsCollection.findOne({
      _id: new ObjectId(id),
    });

    if (!event) {
      return res.status(404).send({
        message: "Event not found!",
      });
    }

    res.status(200).send({
      success: true,
      event,
    });
  } catch (error) {
    console.error(error);

    res.status(500).send({
      message: "Failed to fetch event details!",
    });
  }
});

//join

app.post("/join-event",verifyToken, async (req, res) => {
  try {
    const { eventId, userEmail, userName } = req.body;

    if (!eventId || !userEmail || !userName) {
      return res.status(400).send({
        message: "All fields are required!",
      });
    }

    if (!ObjectId.isValid(eventId)) {
      return res.status(400).send({
        message: "Invalid event ID!",
      });
    }

    // Check if event exists
    const event = await eventsCollection.findOne({
      _id: new ObjectId(eventId),
    });

    if (!event) {
      return res.status(404).send({
        message: "Event not found!",
      });
    }

    // Check if the creator is trying to join their own event
    if (
      event.createdBy?.toLowerCase() === userEmail.toLowerCase()
    ) {
      return res.status(403).send({
        message: "You cannot join your own event!",
      });
    }

    // Check if user already joined
    const alreadyJoined = await participantsCollection.findOne({
      eventId: new ObjectId(eventId),
      userEmail: userEmail,
    });

    if (alreadyJoined) {
      return res.status(409).send({
        message: "You have already joined this event!",
      });
    }

    // Save participant information
    const result = await participantsCollection.insertOne({
      eventId: new ObjectId(eventId),
      eventTitle: event.title,
      userEmail,
      userName,
      joinedAt: new Date(),
    });

    res.status(201).send({
      success: true,
      message: "Successfully joined the event!",
      insertedId: result.insertedId,
    });

  } catch (error) {
    console.error(error);

    // Handle duplicate join
    if (error.code === 11000) {
      return res.status(409).send({
        message: "You have already joined this event!",
      });
    }

    res.status(500).send({
      message: "Failed to join event!",
    });
  }
});


//email
app.get("/joined-events",verifyToken, async (req, res) => {
  try {
    const { email } = req.query;

    if (!email) {
      return res.status(400).send({
        message: "User email is required!",
      });
    }

    const joinedEvents = await participantsCollection.aggregate([
      {
        $match: {
          userEmail: email,
        },
      },
      {
        $lookup: {
          from: "events",
          localField: "eventId",
          foreignField: "_id",
          as: "event",
        },
      },
      {
        $unwind: "$event",
      },
      {
        $sort: {
          "event.eventDate": 1,
        },
      },
      {
        $project: {
          _id: "$event._id",
          title: "$event.title",
          image: "$event.image",
          location: "$event.location",
          eventType: "$event.eventType",
          eventDate: "$event.eventDate",
          description: "$event.description",
          joinedAt: 1,
        },
      },
    ]).toArray();

    res.status(200).send({
      success: true,
      count: joinedEvents.length,
      joinedEvents,
    });

  } catch (error) {
    console.error(error);

    res.status(500).send({
      message: "Failed to fetch joined events!",
    });
  }
});

//my-events
app.get("/my-events",verifyToken, async (req, res) => {
  try {
    const { email } = req.query;

    if (!email) {
      return res.status(400).send({
        message: "User email is required!",
      });
    }

    const myEvents = await eventsCollection
      .find({
        createdBy: email,
      })
      .sort({ eventDate: 1 })
      .toArray();

    res.status(200).send({
      success: true,
      count: myEvents.length,
      events: myEvents,
    });
  } catch (error) {
    console.error(error);

    res.status(500).send({
      message: "Failed to fetch your events!",
    });
  }
});

// update event
app.patch("/events/:id", async (req, res) => {
  try {
    const id = req.params.id;
    const updatedEvent = req.body;

    const result = await eventsCollection.updateOne(
      { _id: new ObjectId(id) },
      {
        $set: updatedEvent,
      }
    );

    if (result.matchedCount === 0) {
      return res.status(404).json({
        message: "Event not found",
      });
    }

    res.status(200).json({
      message: "Event updated successfully",
    });

  } catch (error) {
    console.error(error);

    res.status(500).json({
      message: "Failed to update event",
    });
  }
});
//delete
app.delete("/events/:id", async (req, res) => {
  try {
    const id = req.params.id;

    if (!ObjectId.isValid(id)) {
      return res.status(400).send({
        message: "Invalid event ID",
      });
    }

    const query = { _id: new ObjectId(id) };

    const result = await eventsCollection.deleteOne(query);

    if (result.deletedCount === 0) {
      return res.status(404).send({
        message: "Event not found",
      });
    }

    res.send({
      success: true,
      message: "Event deleted successfully",
    });

  } catch (error) {
    console.error(error);

    res.status(500).send({
      message: "Failed to delete event",
    });
  }
});


//http://localhost:8000
app.post("/create-event",verifyToken, async (req, res) => {
  try {
    const data = req.body;

    if (!data.createdBy) {
      return res.status(400).send({
        message: "Creator information is required!",
      });
    }

    const result = await eventsCollection.insertOne({
      ...data,
      createdAt: new Date(),
    });

    res.status(201).send({
      success: true,
      message: "Event created successfully!",
      insertedId: result.insertedId,
    });
  } catch (error) {
    console.error(error);

    res.status(500).send({
      message: "Failed to create event!",
    });
  }
});


//initial code
app.get("/", (req, res) => {
  res.send("Hello World from Tazbir..");
});


if (process.env.NODE_ENV !== "production") {
  app.listen(port, () => {
    console.log(`Example app listening on port ${port}`);
  });
}

// Vercel-কে সার্ভার রিকোয়েস্ট হ্যান্ডেল করার জন্য app এক্সপোর্ট করা আবশ্যক
export default app;
