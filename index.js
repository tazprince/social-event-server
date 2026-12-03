import express from "express";
import { MongoClient } from 'mongodb';
import cors from 'cors'
import "dotenv/config";

const app = express();

const port = 8000;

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

//http://localhost:8000/
app.post('/create-event', async(req, res) => {
  const data = req.body

  const result = await eventsCollection.insertOne(data)

  res.send(result)
})


//initial code
app.get("/", (req, res) => {
  res.send("Hello World from Tazbir..");
});

app.listen(port, () => {
  console.log(`Example app listening on port ${port}`);
});
