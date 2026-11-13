// shared/eventBus.js
// The only file that talks to Kafka. Every service uses these four functions.

// kafkajs v2 prints a long warning about its partitioner on every producer. Silence it.
process.env.KAFKAJS_NO_PARTITIONER_WARNING = process.env.KAFKAJS_NO_PARTITIONER_WARNING || '1';

const { Kafka, logLevel } = require('kafkajs');
const { TOPICS } = require('./topics');

let producer = null;
const consumers = [];

function makeKafka(clientId) {
  return new Kafka({
    clientId,
    brokers: [process.env.KAFKA_BROKER || 'localhost:9092'],
    logLevel: logLevel.WARN, // hide the chatty INFO lines; keep warnings and errors
    retry: { retries: 10 },
  });
}

// Kafka creates a topic lazily, the first time someone PUBLISHES to it. A service that only
// LISTENS (Wallet, Notification) would ask for a topic that doesn't exist yet and crash with
// "This server does not host this topic-partition". So every service first makes sure all our
// topics exist. Creating a topic that already exists is harmless, so this is safe to repeat.
async function ensureTopics(kafka) {
  const admin = kafka.admin();
  await admin.connect();
  try {
    await admin.createTopics({
      waitForLeaders: true, // don't return until the topics are really ready to use
      topics: Object.values(TOPICS).map((topic) => ({ topic, numPartitions: 1, replicationFactor: 1 })),
    });
  } finally {
    await admin.disconnect();
  }
}

async function connectProducer(clientId) {
  const kafka = makeKafka(clientId);
  await ensureTopics(kafka);
  producer = kafka.producer();
  await producer.connect();
  console.log(`[${clientId}] Kafka producer connected`);
  return producer;
}

async function publishEvent(topic, event, data) {
  if (!producer) throw new Error('Producer not connected');
  const message = {
    event,
    data,
    timestamp: new Date().toISOString(),
  };
  await producer.send({
    topic,
    messages: [{ value: JSON.stringify(message) }],
  });
  console.log(`-> Published ${event} to ${topic}`);
}

async function subscribe(clientId, groupId, topic, handler) {
  const kafka = makeKafka(clientId);
  await ensureTopics(kafka);
  const consumer = kafka.consumer({ groupId });
  await consumer.connect();
  await consumer.subscribe({ topic, fromBeginning: false });
  await consumer.run({
    eachMessage: async ({ partition, message }) => {
      try {
        const parsed = JSON.parse(message.value.toString());
        // One line per event received, so you can watch events arrive in each service's terminal
        console.log(`[${clientId}] <- ${parsed.event} from ${topic} (group ${groupId}, partition ${partition}, offset ${message.offset})`);
        await handler(parsed);
      } catch (err) {
        console.error(`Error processing message from ${topic}:`, err.message);
      }
    },
  });
  consumers.push(consumer);
  console.log(`[${clientId}] Subscribed to ${topic} as ${groupId}`);
}

async function disconnect() {
  if (producer) await producer.disconnect();
  for (const c of consumers) await c.disconnect();
}

module.exports = { connectProducer, publishEvent, subscribe, disconnect };