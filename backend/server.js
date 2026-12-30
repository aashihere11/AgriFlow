const express = require('express');
const cors = require('cors');
const dotenv = require('dotenv');
const connectDB = require('./config/db');
const cookieParser = require("cookie-parser");
dotenv.config();
connectDB();
require('./jobs/expireOrders');
const aiRoutes = require("./routes/ai.routes");
const reviewRoutes = require("./routes/review.routes");
const productRoutes = require("./routes/product.routes");
const orderRoutes = require("./routes/order.routes");
const cartRoutes = require("./routes/cart.routes");
const userRoutes = require("./routes/user.routes");
const redisClient = require('./config/redis');



const app = express();
app.use(cors({
  origin:  process.env.CLIENT_URL || "http://localhost:5173",
  credentials: true
}));
const PORT = process.env.PORT || 3000;

app.use(cookieParser());
app.use(express.json({
  verify: (req, res, buf) => {req.rawBody = buf;}
}));


app.use("/api/ai", aiRoutes);
app.use("/api/reviews", reviewRoutes);
app.use("/api/products", productRoutes);
app.use("/api/orders", orderRoutes);
app.use("/api/cart", cartRoutes);
app.use("/api/users", userRoutes);




app.listen(PORT, '0.0.0.0', () => {
  console.log(`Server is running on port ${PORT}`);
});

