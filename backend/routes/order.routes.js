const express = require("express");
const authenticate = require("../middleware/authenticate.js");
const Product = require("../Models/Product.js");
const Order = require("../Models/Order.js");
const crypto = require("crypto");
const router = express.Router();
const { razorpay } = require("../config/client");
const clearProductCache = require("../utils/cache");


router.post('/payment/verify', authenticate, async (req, res) => {

  try {
    const { verifyData, checkoutItems, form, slot } = req.body;
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = verifyData;


    const sign = razorpay_order_id + "|" + razorpay_payment_id;
    const expectedSign = crypto
      .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
      .update(sign.toString())
      .digest("hex");

    let totalAmount = 0;
    checkoutItems.forEach((item) => {
      totalAmount += item.price * item.quantity;
    });

    if (razorpay_signature === expectedSign) {

      const newOrder = new Order({
        user: req.user._id,
        orderItems: checkoutItems.map(item => ({
          name: item.product?.name || item.name,
          image: item.product?.image?.url || item.image,
          price: item.price,
          unit: item.product?.unit || item.unit,
          quantity: item.quantity,
          product: item.product?._id || item.product,

          farmer: item.farmerId,

          status: 'Pending'
        }
      )),
        shippingAddress: form,
        slot: slot,
        paymentInfo: {
          razorpay_order_id,
          razorpay_payment_id,
          razorpay_signature,
        },
        totalAmount: totalAmount,
        paymentStatus: 'Paid',
        overallStatus: 'Placed'
      });
      await newOrder.save();

        for (const item of checkoutItems) {
        const productId = item.product?._id || item.product;
        await Product.findByIdAndUpdate(productId, {
          $inc: { stock: -item.quantity }
        });
        await clearProductCache(productId, item.farmerId);
      }

      return res.json({ success: true, message: "Payment verified & Order saved successfully!" });

    } else {
      return res.status(400).json({ success: false, message: "Invalid signature!" });
    }

  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

router.get('/farmer/orders', authenticate, async (req, res) => {
  try {
    const farmerId = req.user._id;

    const farmerProducts = await Product.find({ farmer: farmerId }).select('_id');
    const productIds = farmerProducts.map(p => p._id.toString());

    const orders = await Order.find({ "orderItems.product": { $in: productIds } }).sort({ createdAt: -1 });

    const modifiedOrders = orders.map(order => {
      const orderObj = order.toObject();

      orderObj.orderItems = orderObj.orderItems.filter(item =>
        productIds.includes(item.product.toString())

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
    res.status(500).json({
      success: false,
      message: "Farmer orders fetch karne mein error aayi",
      error: error.message
    });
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

  try {
    const { checkoutItems } = req.body;
    let totalAmount = 0;

    for (let item of checkoutItems) {
      const product = await Product.findById(item.product._id);

      if (!product) {
        return res.status(404).json({ success: false, message: "Product not found!" });
      }

      totalAmount += product.price * item.quantity;

    }

    const options = {
      amount: Math.round(totalAmount * 100),
      currency: "INR",
      receipt: `receipt_${Date.now()}`
    };

    const order = await razorpay.orders.create(options);
    res.json({ success: true, order });

  } catch (error) {
    res.status(500).json({ success: false, message: "Server error" });
  }
});


router.put('/update-item-status/:orderId/:itemId', authenticate, async (req, res) => {
  try {
    const { orderId, itemId } = req.params;
    const { status } = req.body;
    const farmerId = req.user._id;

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