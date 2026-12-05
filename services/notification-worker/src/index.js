import pg from "pg";
import amqp from "amqplib";

const { Pool } = pg;
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 5 });
pool.on("error", (error) => console.error("Unexpected notification database pool error:", error.message));
const queue = "order.notifications";

async function start() {
  let connection;
  while (!connection) {
    try { connection = await amqp.connect(process.env.RABBITMQ_URL); }
    catch (error) {
      console.error("RabbitMQ connection failed; retrying in 3 seconds", error.message);
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
  }
  const channel = await connection.createChannel();
  await channel.assertQueue(queue, { durable: true });
  await channel.prefetch(10);
  console.log("Notification worker consuming order events");
  channel.consume(queue, async (message) => {
    if (!message) return;
    try {
      const event = JSON.parse(message.content.toString());
      await pool.query(
        "UPDATE orders SET notification_status='sent' WHERE id=$1 AND notification_status='pending'",
        [event.orderId]
      );
      console.log(JSON.stringify({ event: "order_confirmation_logged", orderId: event.orderId, email: event.email || null, total: event.total }));
      channel.ack(message);
    } catch (error) {
      console.error("Order confirmation event failed", error);
      channel.nack(message, false, false);
    }
  }, { noAck: false });
  connection.on("close", () => { console.error("RabbitMQ connection closed"); process.exit(1); });
}

start().catch((error) => { console.error("Notification worker failed to start", error); process.exit(1); });
