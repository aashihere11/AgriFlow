const express = require("express");
const mongoose = require('mongoose');
const authenticate = require("../middleware/authenticate.js");
const Product = require("../Models/Product.js");
const Order = require("../Models/Order.js");
const Cart = require("../Models/Cart.js");
const crypto = require("crypto");
const router = express.Router();
const { razorpay } = require("../config/client");
const clearProductCache = require("../utils/cache");

router.post("/payment/webhook", async (req, res) => {
  try {
    const expected = crypto
      .createHmac("sha256", process.env.RAZORPAY_WEBHOOK_SECRET)
      .update(req.rawBody)
      .digest("hex");

    if (expected !== req.headers['x-razorpay-signature']) {
      return res.status(400).json({ success: false, message: "Invalid signature" });
    }

    if (req.body.event !== 'payment.captured') {
      return res.status(200);
    }

    const payment = req.body.payload.payment.entity;
    const filter = { "paymentInfo.razorpay_order_id": payment.order_id };

    const order = await Order.findOneAndUpdate(
      { ...filter, paymentStatus: "Pending" },
      { paymentStatus: 'Paid', overallStatus: 'Placed', "paymentInfo.razorpay_payment_id": payment.id },
      { new: true }
    );

    if (order) {
      await Cart.updateOne(
        { user: order.user },
        { $pull: { items: { product: { $in: order.orderItems.map(i => i.product) } } } }
      );
    } else {
      const late = await Order.findOneAndUpdate(
        { ...filter, paymentStatus: 'Failed' },
        { paymentStatus: 'Refunded', "paymentInfo.razorpay_payment_id": payment.id }
      );

      if (late) {
        try {
          await razorpay.payments.refund(payment.id, { amount: payment.amount });
        } catch (err) {
          await Order.updateOne({ _id: late._id }, { paymentStatus: 'Failed' });
          throw err;
        }
      }
    }
     res.status(200).json({
      success: true,
      message: "webhook successfull"
  
    });
  }
  catch (error) {
    console.error("Webhook error:", error);
    res.sendStatus(500);   // Razorpay dobara bhejega
  }
});
router.post('/payment/verify', authenticate, async (req, res) => {
  try {
    const { verifyData } = req.body;
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = verifyData;


    const sign = razorpay_order_id + "|" + razorpay_payment_id;
    const expectedSign = crypto
      .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
      .update(sign)
      .digest("hex");

    if (expectedSign !== razorpay_signature) {
      return res.status(400).json({ success: false, message: "Invalid signature" });
    }

    const order = await Order.findOneAndUpdate(
      {
        user: req.user._id, "paymentInfo.razorpay_order_id": razorpay_order_id,
        paymentStatus: 'Pending'
      },
      {
        paymentStatus: 'Paid', overallStatus: 'Placed',
        "paymentInfo.razorpay_payment_id": razorpay_payment_id,
        "paymentInfo.razorpay_signature": razorpay_signature
      },
      { new: true }
    );

    if (!order) {
      return res.status(409).json({ success: false, message: "Order already processed ya expired" });
    }

    const orderedIds = order.orderItems.map(item => item.product);

    await Cart.updateOne(
      { userId: req.user._id },
      { $pull: { items: { product: { $in: orderedIds } } } }
    );

    return res.json({ success: true, message: "Payment verified successfully!" });

  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

router.get('/farmer/orders', authenticate, async (req, res) => {
  try {

    if (!req.user || req.user.role !== 'farmer') {
      return res.status(403).json({ success: false, message: 'Farmer access required' });
    }
    const farmerId = req.user._id.toString();;

    const orders = await Order.find({
      "orderItems.farmer": farmerId,
      paymentStatus: 'Paid'
    }).sort({ createdAt: -1 });

    const modifiedOrders = orders.map(order => {
      const orderObj = order.toObject();

      orderObj.orderItems = (orderObj.orderItems || []).filter(
        item => item.farmer && item.farmer.toString() === farmerId
      );


      const newTotalAmount = orderObj.orderItems.reduce((sum, item) => {
        return sum + (item.price * item.quantity);
      }, 0);


      orderObj.totalAmount = newTotalAmount;
      return orderObj;
    });

    res.status(200).json({
      success: true,
      count: orders.length,
      orders: modifiedOrders
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: "Farmer orders fetch karne mein error aayi" });
  }
});

router.get('/my-orders', authenticate, async (req, res) => {
  try {

    const orders = await Order.find({ user: req.user._id }).populate({
      path: 'orderItems.farmer',
      select: 'username'
    }).sort({ createdAt: -1 });

    res.status(200).json({
      success: true,
      orders
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Orders fetch karne mein error aayi",
      error: error.message
    });
  }
});


// ✅ 100% SECURE CODE
router.post('/create-order', authenticate, async (req, res) => {
  const session = await mongoose.startSession();
  try {
    const { checkoutItems, form, slot } = req.body;

    let totalAmount = 0;
    const orderItems = [];
    for (let item of checkoutItems) {
      const qty = item.quantity;

      if (!Number.isInteger(qty) || qty < 1) {
        return res.status(400).json({ success: false, message: "Invalid quantity" });
      }
      const product = await Product.findById(item.product._id);

      if (!product) {
        return res.status(404).json({ success: false, message: "Product not found!" });
      }

      totalAmount += product.price * qty;

      orderItems.push({
        product: product._id, name: product.name, price: product.price,
        image: product.image?.url, unit: product.unit,
        farmer: product.farmer, quantity: qty, status: 'Pending'
      });

    }

    const options = {
      amount: Math.round(totalAmount * 100),
      currency: "INR",
      receipt: `receipt_${Date.now()}`
    };

    const order = await razorpay.orders.create(options);
    await session.withTransaction(async () => {
      for (const i of orderItems) {
        const reserved = await Product.findOneAndUpdate(
          { _id: i.product, stock: { $gte: i.quantity } },
          { $inc: { stock: -i.quantity } },
          { session }
        );
        if (!reserved) throw new Error("Out of stock");
      }
      await Order.create([{
        user: req.user._id, orderItems, shippingAddress: form, slot, totalAmount,
        paymentInfo: { razorpay_order_id: order.id },
        paymentStatus: 'Pending', overallStatus: 'Pending',
        expiresAt: new Date(Date.now() + 15 * 60 * 1000)
      }], { session })
    })
    for (const i of orderItems) await clearProductCache(i.product, i.farmer);

    res.json({ success: true, order });
  }
  catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: "Server error" });
  } finally {
    await session.endSession(); // 4. session band
  }
});


router.put('/update-item-status/:orderId/:itemId', authenticate, async (req, res) => {
  try {
    const { orderId, itemId } = req.params;
    const { status } = req.body;
    const farmerId = req.user._id;

    if (req.user.role !== 'farmer') {
      return res.status(403).json({ success: false, message: 'Farmer access required' });
    }

    if (!mongoose.isValidObjectId(orderId) || !mongoose.isValidObjectId(itemId)) {
      return res.status(400).json({ success: false, message: 'Invalid order or item id' });
    }

    if (!['Packed', 'On The Way', 'Delivered'].includes(status)) {
      return res.status(400).json({ success: false, message: 'Invalid item status' });
    }

    const order = await Order.findById(orderId);
    if (!order) {
      return res.status(404).json({ success: false, message: "Order nahi mila!" });
    }

    const item = order.orderItems.id(itemId);
    if (!item) {
      return res.status(404).json({ success: false, message: "Item nahi mila!" });
    }

    if (item.farmer.toString() !== farmerId.toString()) {
      return res.status(403).json({
        success: false,
        message: "Aapko is item ko update karne ki permission nahi hai!"
      });
    }

    const allowedNextStatus = {
      Pending: 'Packed',
      Packed: 'On The Way',
      'On The Way': 'Delivered'
    };

    if (allowedNextStatus[item.status] !== status) {
      return res.status(409).json({
        success: false,
        message: `Cannot change an item from ${item.status} to ${status}`
      });
    }

    item.status = status;

    const allDelivered = order.orderItems.every(i => i.status === 'Delivered');
    const allPacked = order.orderItems.every(i => i.status === 'Packed');
    const allOnTheWay = order.orderItems.every(i => i.status === 'On The Way');

    const statuses = order.orderItems.map(i => i.status);
    const hasPending = statuses.includes('Pending');
    const hasPackedOrMore = statuses.some(i => i.status === 'Packed' || i.status === 'Delivered' || i.status === 'On The Way');

    const farmerMap = {};
    order.orderItems.forEach(i => {
      const fId = i.farmer.toString();
      if (!farmerMap[fId]) farmerMap[fId] = [];
      farmerMap[fId].push(i.status);
    });
    const uniqueFarmersCount = Object.keys(farmerMap).length;
    const isActuallyPartial = uniqueFarmersCount > 1 && hasPending && hasPackedOrMore;

    if (allDelivered) {
      order.overallStatus = 'Delivered';
      order.isPartialDelivery = false;
    } else if (allPacked) {
      order.overallStatus = 'Packed';
      order.isPartialDelivery = false;
    } else if (allOnTheWay) {
      order.overallStatus = 'On The Way';
      order.isPartialDelivery = false;
    } else if (isActuallyPartial) {
      order.overallStatus = 'Processing';
      order.isPartialDelivery = true;
    } else {
      order.overallStatus = 'Placed';
      order.isPartialDelivery = false;
    }

    await order.save();

    res.status(200).json({
      success: true,
      message: `Item status updated to ${status}`,
      order
    });

  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

module.exports = router;
