const express = require('express');
const cors = require('cors');
const dotenv = require('dotenv');
const connectDB = require('./config/db');
const cookieParser = require("cookie-parser");
dotenv.config();
connectDB();
const aiRoutes = require("./routes/ai.routes");
const reviewRoutes = require("./routes/review.routes");
const productRoutes = require("./routes/product.routes");
const orderRoutes = require("./routes/order.routes");
const cartRoutes = require("./routes/cart.routes");
const userRoutes = require("./routes/user.routes");
const redisClient = require('./config/redis');



const app = express();
app.use(cors({
  origin: "http://localhost:5173",
  credentials: true
}));

app.use(cookieParser());
app.use(express.json());


app.use("/", aiRoutes);
app.use("/", reviewRoutes);
app.use("/", productRoutes);
app.use("/", orderRoutes);
app.use("/", cartRoutes);
app.use("/", userRoutes);




app.listen(3000, () => {
  console.log('Server is running on http://localhost:3000')
});

