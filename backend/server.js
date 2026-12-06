const express = require('express');
const cors = require('cors');
const bcrypt = require("bcryptjs");
const dotenv = require('dotenv');
const connectDB = require('./config/db');
const User = require("./Models/User.js");
const jwt = require('jsonwebtoken');
const dns = require("dns");
const cookieParser = require("cookie-parser");
const authenticate = require("./middleware/authenticate.js");
const ImageKit = require('@imagekit/nodejs');
const multer = require("multer");
const { toFile } = require("@imagekit/nodejs");
const Product = require("./Models/Product.js");
const mongoose = require("mongoose");
const Cart = require("./Models/Cart.js");
const Razorpay = require("razorpay");
const Order = require("./Models/Order.js");
const crypto = require("crypto");
const Withdraw = require("./Models/Withdraw.js");
const Review = require("./Models/Review.js");
const { GoogleGenAI, Type } = require('@google/genai');

dotenv.config();

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const ai = new GoogleGenAI({ apiKey: GEMINI_API_KEY });


dns.setServers([
  '1.1.1.1',
  '8.8.8.8'
]);

connectDB();

const imagekit = new ImageKit({
  publicKey: process.env.IMAGEKIT_PUBLIC_KEY,
  privateKey: process.env.IMAGEKIT_PRIVATE_KEY,
  urlEndpoint: process.env.IMAGEKIT_URL_ENDPOINT,
});


const upload = multer({ storage: multer.memoryStorage() });

const app = express();
app.use(cors({
  origin: "http://localhost:5173",
  credentials: true
}));

app.use(cookieParser());
app.use(express.json());

const razorpay = new Razorpay({
  key_id: process.env.RAZORPAY_KEY_ID,
  key_secret: process.env.RAZORPAY_KEY_SECRET,
});

const getNearbyFarmerIds = async (consumerCoordinates) => {
  const nearbyFarmers = await User.aggregate([
    {
      $geoNear: {
        near: {
          type: "Point",
          coordinates: consumerCoordinates,
        },
        key: "location",
        distanceField: "distanceInMeters",
        maxDistance: 50000,
        spherical: true,
        query: {
          role: "farmer",
        },
      },
    },
    {
      $project: {
        _id: 1,
      },
    },
  ]);
  // Sirf farmer IDs return karo
  return nearbyFarmers.map((farmer) => farmer._id);
};


app.patch("/update/location", authenticate, async (req, res) => {
  try {
    const { longitude, latitude } = req.body.location;

    if (
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      latitude < -90 || latitude > 90 ||
      longitude < -180 || longitude > 180
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid GPS coordinates"
      });
    }

    const user = await User.findByIdAndUpdate(
      req.user._id,
      {
        $set: {
          location: {
            type: "Point",
            coordinates: [longitude, latitude],
            address: req.user.location?.address || ""
          },
          locationUpdatedAt: new Date()
        }
      },
      { new: true }
    );

    return res.status(200).json({
      success: true,
      message: "Location updated successfully",
      user
    });

  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Unable to update location"
    });
  }
})
async function generateDescription(productName, category) {
  if (!GEMINI_API_KEY) {
    throw new Error("GEMINI_API_KEY is not configured.");
  }

  const response = await ai.models.generateContent({
    model: "gemini-3.5-flash-lite",
    config: {
      systemInstruction:
        "You write clear, helpful, and concise product descriptions in 2-3 sentences.",
    },
    contents: `Generate a description for product: "${productName}" in category: "${category}".`,
  });

  return response.text;
}

async function analyzeProductImage(imageBuffer, mimeType, unit = "kg") {
  const response = await ai.models.generateContent({
    model: "gemini-3.5-flash-lite",
    contents: [
      {
        inlineData: {
          data: imageBuffer.toString("base64"),
          mimeType,
        },
      },
      `Analyze this farm product image for an Indian marketplace. Identify product name, category, freshness grade, 2-sentence description, and realistic price per ${unit} in INR as per todays market price.`,
    ],
    config: {
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          category: {
            type: Type.STRING,
            enum: ["vegetables", "fruits", "grains", "dairy", "spices"],
          },
          freshnessGrade: {
            type: Type.STRING,
            enum: ["Grade A (Farm Fresh)", "Grade B (Standard)", "Needs Quick Sale"],
          },
          suggestedPrice: { type: Type.NUMBER },
          priceRange: { type: Type.STRING },
          priceReason: { type: Type.STRING },
          description: { type: Type.STRING },
        },
        required: [
          "name",
          "category",
          "freshnessGrade",
          "suggestedPrice",
          "priceRange",
          "priceReason",
          "description",
        ],
      },
    },
  });

  return JSON.parse(response.text);
}

app.post("/analyze-product-image", authenticate, upload.single("image"), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: "Product image is required.",
      });
    }

    const unit = req.body.unit || "kg";

    const data = await analyzeProductImage(
      req.file.buffer,
      req.file.mimetype,
      unit
    );

    return res.status(200).json({ success: true, data });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message || "Failed to analyze image.",
    });
  }
}
);
app.post("/generate-description", authenticate, async (req, res) => {
  try {
    const { productName, category } = req.body;

    if (!productName || !category) {
      return res.status(400).json({
        success: false,
        message: "productName and category are required.",
      });
    }

    const description = await generateDescription(productName, category);

    return res.status(200).json({
      success: true,
      description
    });

  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message || "Failed to genrate description.",
    });
  }
})


app.get("/reviews/:id", authenticate, async (req, res) => {
  try {
    const { id: productId } = req.params;

    const reviews = await Review.find({ product: productId })
      .populate("user", "username")
      .sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      count: reviews.length,
      reviews,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message || "Failed to fetch reviews.",
    });
  }
})


const recalculateProductRating = async (productId) => {
  const reviews = await Review.find({ product: productId });
  const numReviews = reviews.length;

  const averageRating =
    numReviews > 0
      ? Number(
        (
          reviews.reduce((sum, item) => sum + Number(item.rating), 0) /
          numReviews
        ).toFixed(1)
      )
      : 0;

  await Product.findByIdAndUpdate(productId, {
    numReviews,
    averageRating,
  });
}

app.post("/createOrUpdateReview", authenticate, async (req, res) => {
  try {
    const { productId, orderId, rating, comment } = req.body;
    const userId = req.user._id;

    const numericRating = Number(rating);

    const orderQuery = {
      user: userId,
      orderItems: {
        $elemMatch: {
          product: productId,
          status: "Delivered",
        },
      }
    };

    const verifiedOrder = await Order.findOne(orderQuery);

    if (!verifiedOrder) {
      return res.status(403).json({
        success: false,
        message: "You can only review products from delivered orders.",
      });
    }

    const product = await Product.findById(productId);
    if (!product) {
      return res.status(404).json({
        success: false,
        message: "Product not found.",
      });
    }

    const existingReview = await Review.findOne({
      user: userId,
      product: productId,
    });

    if (existingReview) {
      return res.status(400).json({
        success: false,
        message: "You have already reviewed this product.",
      });
    }

    const review = await Review.create({
      user: userId,
      product: productId,
      order: verifiedOrder._id,
      rating: numericRating,
      comment: comment.trim(),
    })

    await recalculateProductRating(productId);

    res.status(201).json({ success: true, message: "Review submitted successfully!", review })
  }
  catch (error) {

    if (error.code === 11000) {
      return res.status(400).json({
        success: false,
        message: "You have already reviewed this product.",
      });
    }

    return res.status(500).json({
      success: false,
      message: error.message || "Failed to submit review.",
    });
  }
});


app.get('/my-withdrawals', authenticate, async (req, res) => {
  try {
    const farmerId = req.user._id;
    const withdrawals = await Withdraw.find({ farmerId }).sort({ createdAt: -1 });

    // Calculate total withdrawn amount
    const totalWithdrawn = withdrawals.reduce((sum, item) => sum + item.amount, 0);

    res.status(200).json({
      totalWithdrawn,
      withdrawals
    });
  } catch (error) {
    res.status(500).json({ message: 'Failed to fetch withdrawals', error: error.message });
  }
})

app.post('/withdrawals', authenticate, async (req, res) => {
  try {
    const { amount, fee, netReceivable, method, destination } = req.body;
    const farmerId = req.user._id;

    if (!amount || amount <= 0) {
      return res.status(400).json({ message: 'Invalid withdrawal amount' });
    }

    const withdrawal = await Withdraw.create({
      farmerId,
      amount,
      fee,
      netReceivable,
      method,
      destination
    });

    res.status(201).json({
      message: 'Withdrawal processed successfully',
      withdrawal
    });
  } catch (error) {
    res.status(500).json({ message: 'Server error while processing withdrawal', error: error.message });
  }
})

app.put('/update-item-status/:orderId/:itemId', authenticate, async (req, res) => {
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
      console.log(Processing);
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

app.get('/farmer/orders', authenticate, async (req, res) => {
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

app.get('/my-orders', authenticate, async (req, res) => {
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
app.post('/create-order', authenticate, async (req, res) => {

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

// DELETE API: Cart se specific item hatane ke liye
app.delete('/cart/remove', authenticate, async (req, res) => {
  try {
    const { userId, productId } = req.body;

    let cart = await Cart.findOne({ userId });
    if (!cart) {
      return res.status(404).json({ success: false, message: "Cart not found" });
    }

    cart.items = cart.items.filter(item => item.product.toString() !== productId);

    await cart.save();

    // Updated cart items wapas bhej do
    res.status(200).json({
      success: true,
      message: "Item removed from cart",
      cartItems: cart.items
    });

  } catch (error) {
    res.status(500).json({ success: false, message: "Server error", error: error.message });
  }
});

app.post('/payment/verify', authenticate, async (req, res) => {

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
        })),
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

      return res.json({ success: true, message: "Payment verified & Order saved successfully!" });

    } else {
      return res.status(400).json({ success: false, message: "Invalid signature!" });
    }

  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

app.put('/cart/update-quantity', authenticate, async (req, res) => {

  try {
    const { userId, productId, quantity } = req.body;

    const cart = await Cart.findOne({ userId });
    if (!cart) {
      return res.status(404).json({ success: false, message: "Cart not found" });
    }

    const itemIndex = cart.items.findIndex(item => item.product.toString() === productId);

    cart.items[itemIndex].quantity = quantity;
    await cart.save();
    return res.status(200).json({ success: true, message: "Quantity updated", cartItems: cart.items });


  } catch (error) {
    res.status(500).json({ success: false, message: "Server error", error: error.message });
  }
});



app.get('/cart/:userId', authenticate, async (req, res) => {

  try {
    const { userId } = req.params;

    const cart = await Cart.findOne({ userId }).populate('items.product', 'image , name , unit');

    if (!cart) {
      return res.status(200).json({ items: [] });
    }

    res.status(200).json({
      success: true,
      cartItems: cart.items
    });
  } catch (error) {
    res.status(500).json({ message: "Server error", error: error.message });
  }
});

app.post('/cart/add', authenticate, async (req, res) => {

  try {
    const userId = req.user._id;
    const { productId, quantity } = req.body;


    const product = await Product.findById(productId);

    if (!product) {
      return res.status(404).json({ success: false, message: "Product not found" });
    }

    const qty = quantity || 1;
    const price = product.price;
    const farmerId = product.farmer

    let cart = await Cart.findOne({ userId });

    if (cart) {
      const itemIndex = cart.items.findIndex(item => item.product.toString() === productId);

      if (itemIndex > -1) {
        cart.items[itemIndex].quantity += qty;
      } else {
        cart.items.push({
          product: productId,
          quantity: qty,
          price,
          farmerId
        });
      }

      await cart.save();
    } else {

      cart = await Cart.create({
        userId,
        items: [
          {
            product,
            quantity: qty,
            price,
            farmerId
          }
        ]
      });
    }

    res.status(200).json({
      success: true,
      message: "Product added to cart successfully!",
      cart
    });

  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});


app.patch("/update/personal-info", authenticate, async (req, res) => {
  try {
    const userId = req.user._id;

    const [existingEmail, existingUsername] = await Promise.all([
      User.findOne({ email: req.body.email, _id: { $ne: userId } }),
      User.findOne({ username: req.body.username, _id: { $ne: userId } })
    ]);


    if (existingEmail) {
      return res.status(400).json({
        success: false,
        message: "This email is already registered by another user!"
      });
    }

    if (existingUsername) {
      return res.status(400).json({
        success: false,
        message: "This username is already taken!"
      });
    }

    const { bankName, accountNumber, ifscCode, upiId, accountHolderName } = req.body;

    const isComplete = Boolean(bankName && accountNumber && ifscCode && upiId && accountHolderName);

    const updateFields = {
      ...req.body,
      isProfileComplete: isComplete
    };

    if (req.body.location && Array.isArray(req.body.location.coordinates)) {
      updateFields.locationUpdatedAt = new Date();
    }

    const updatedData = await User.findByIdAndUpdate(
      userId,
      {
        $set: updateFields
      },
      { returnDocument: 'after', runValidators: true }
    ).select("-password");

    if (!updatedData) {
      return res.status(404).json({ success: false, message: "User not found" });
    }

    res.status(200).json({
      success: true,
      message: "Profile updated successfully",
      user: updatedData
    });

  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

app.get("/me", authenticate, async (req, res) => {
  try {

    const user = await User.findById(req.user._id).select("-password");

    if (!user) {
      return res.status(404).json({ success: false, message: "User not found" });
    }

    res.status(200).json({
      success: true,
      user
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }

});


app.patch("/users/update-welcome-status", authenticate, async (req, res) => {
  try {
    const userId = req.user._id;

    const user = await User.findByIdAndUpdate(
      userId,
      { hasSeenWelcomeModal: true },
      { returnDocument: 'after' }
    ).select("-password");


    if (!user) {
      return res.status(404).json({ success: false, message: "User not found" });
    }

    res.status(200).json({
      success: true,
      message: "Welcome status updated successfully",
      user
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
})



app.patch('/product/edit/:id', authenticate, upload.single("image"), async (req, res) => {
  try {
    const { id } = req.params;

    const existingProduct = await Product.findById(id);
    if (!existingProduct) {
      return res.status(404).json({ success: false, message: "Product not found" });
    }

    const updateData = {
      name: req.body.name,
      description: req.body.description,
      stock: req.body.stock,
      unit: req.body.unit,
      price: req.body.price,
      category: req.body.category,
    };

    if (req.file) {

      const uploadResponse = await imagekit.files.upload({
        file: await toFile(req.file.buffer, req.file.originalname),
        fileName: req.file.originalname,
        folder: "/products",
        useUniqueFileName: true,
      });

      updateData.image = {
        url: uploadResponse.url,
        fileId: uploadResponse.fileId
      }

      if (existingProduct.image.url && existingProduct.image.fileId) {
        await imagekit.files.delete(existingProduct.image.fileId);
      }
    }

    const updatedProduct = await Product.findByIdAndUpdate(
      id,
      updateData,
      { returnDocument: 'after' }
    );

    if (!updatedProduct) {
      return res.status(404).json({ success: false, message: "Product nahi mila!" });
    }

    res.status(200).json({
      success: true,
      message: "Product successfully updated ✨",
      updatedProduct
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});


app.delete('/product/delete/:id', authenticate, async (req, res) => {
  try {
    const { id } = req.params;

    const deletedProduct = await Product.findByIdAndDelete(id);

    if (!deletedProduct) {
      return res.status(404).json({ success: false, message: "Product Not Found" });
    }

    if (deletedProduct.image && deletedProduct.image.fileId) {
      await imagekit.files.delete(deletedProduct.image.fileId);
    }

    res.status(200).json({ success: true, message: "Product successfully deleted  🗑️" });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

app.get('/farmer/:farmerId', authenticate, async (req, res) => {
  try {
    const { farmerId } = req.params;

    // Database se us farmer ke saare products dhoondo
    const products = await Product.find({ farmer: farmerId });

    if (!products || products.length === 0) {
      Ima
      return res.status(404).json({ message: "No products found for this farmer." });
    }

    res.status(200).json({ success: true, products });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

app.post(
  "/products/createproduct", authenticate, upload.single("image"),
  async (req, res) => {
    try {
      const {
        name,
        description,
        price,
        category,
        stock,
        unit,
      } = req.body;


      // Upload image to ImageKit
      const imageResult = await imagekit.files.upload({
        file: await toFile(req.file.buffer, req.file.originalname),
        fileName: req.file.originalname,
        folder: "/products",
        useUniqueFileName: true,
      });

      // Save product and ImageKit URL in MongoDB
      const product = await Product.create({
        name,
        description,
        price,
        category,
        stock,
        unit,
        image: {
          url: imageResult.url,
          fileId: imageResult.fileId
        },
        farmer: req.user._id,
      });

      return res.status(201).json({
        success: true,
        message: "Product created successfully",
        product,
      });
    } catch (error) {
      console.error("CREATE PRODUCT ERROR:", error);

      return res.status(500).json({
        success: false,
        message: error.message,
      });
    }
  }
);

// GET similar products from the same category. This route must be before /products/:id.
app.get('/products/:id/similar', authenticate, async (req, res) => {
  try {
    const { id: productId } = req.params;

    if (!mongoose.isValidObjectId(productId)) {
      return res.status(400).json({ success: false, message: "Invalid product id" });
    }

    const product = await Product.findById(productId).select('category');

    if (!product) {
      return res.status(404).json({ success: false, message: "Product not found" });
    }

    const products = await Product.find({
      category: product.category,
      _id: { $ne: product._id }
    })
      .populate('farmer', 'username location')
      .limit(4);

    return res.status(200).json({ success: true, products });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Unable to fetch similar products" });
  }
});

// GET one product by id
app.get('/products/:id', async (req, res) => {
  try {
    const { id: productId } = req.params;

    if (!mongoose.isValidObjectId(productId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid product id"
      });
    }

    const product = await Product.findById(productId)
      .populate('farmer', 'username location');

    if (!product) {
      return res.status(404).json({
        success: false,
        message: "Product nahi mila!"
      });
    }
    res.status(200).json({
      success: true,
      product
    });

  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

// Fetch all products from database
app.get("/products", authenticate, async (req, res) => {
  try {
    const user = req.user;
    const consumer = await User.findById(user._id);
    const coordinates = consumer.location?.coordinates;

    const nearbyFarmerIds = await getNearbyFarmerIds(coordinates);

    const { category } = req.query;
    const filter = {};

    if (user.role === "farmer") {
      // Farmer: only own products
      filter.farmer = user._id;
    } else if (req.user.role === "consumer") {
      filter.farmer = {
        $in: nearbyFarmerIds
      }
    };


    if (category && category.toLowerCase() !== "all") {
      filter.category = category;
    }

    const products = await Product.find(filter).populate('farmer', 'username location');
    res.status(200).json({
      success: true,
      products
    });

  } catch (error) {
    console.error("Error fetching products:", error);
    res.status(500).json({ success: false, message: "Server Error" });
  }
});

app.post("/create-user", async (req, res) => {
  try {
    const username = req.body.username?.trim();
    const email = req.body.email?.trim().toLowerCase();
    const phone = String(req.body.phone ?? "").trim();
    const password = req.body.password;
    const role = req.body.role;
    const requestedLocation = req.body.location;
    const location = role === "farmer" && requestedLocation
      ? {
        type: "Point",
        coordinates: Array.isArray(requestedLocation.coordinates)
          ? requestedLocation.coordinates
          : undefined,
        address: typeof requestedLocation.address === "string"
          ? requestedLocation.address.trim()
          : ""
      }
      : undefined;

    if (!email || !username || !phone || !password) {
      return res.status(400).json({
        success: false,
        message: "All fields are required"
      });
    }

    if (!/\S+@\S+\.\S+/.test(email)) {
      return res.status(400).json({
        success: false,
        message: "Please enter a valid email"
      });
    }

    if (!/^\d{10}$/.test(phone)) {
      return res.status(400).json({
        success: false,
        message: "Phone number must be 10 digits"
      });
    }



    const hashedPassword = await bcrypt.hash(password, 10);
    const user = await User.create({
      username,
      email,
      password: hashedPassword,
      role,
      phone,
      location,
      locationUpdatedAt: location?.coordinates ? new Date() : null
    });

    const token = jwt.sign(
      {
        _id: user._id,
        username: user.username,
        role: user.role
      },
      process.env.JWT_SECRET,
      { expiresIn: "10h" }
    );

    res.cookie("token", token, {
      httpOnly: true,
      secure: false,
      sameSite: "strict"
    });
    return res.status(201).json({
      success: true,
      message: "Account created successfully"
    });

  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "Username or email already exists"
      });
    }

    if (error.name === "ValidationError") {
      return res.status(400).json({
        success: false,
        message: error.message
      });
    }

    return res.status(500).json({
      success: false,
      message: "Unable to create account"
    });
  }
});

app.post("/login", async (req, res) => {
  console.log(req.body);
  const { email, password } = req.body;

  const user = await User.findOne({ email });

  if (!user) {
    return res.status(401).json({ message: "Invalid credentials" });
  }

  const match = await bcrypt.compare(password, user.password);

  if (!match) {
    return res.status(401).json({ message: "Invalid credentials" });
  }

  const token = jwt.sign(
    {
      _id: user._id,
      username: user.username,
      role: user.role
    },
    process.env.JWT_SECRET,
    { expiresIn: "1h" }
  );

  res.cookie("token", token, {
    httpOnly: true,
    secure: false,
    sameSite: "strict"
  });

  res.json({
    success: true,
    message: "Login successful"
  });
});

app.post("/logout", (req, res) => {

  res.clearCookie("token", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
  });

  res.status(200).json({
    success: true,
    message: "Logged out and cookie cleared",
  });
});


app.listen(3000, () => {
  console.log('Server is running on http://localhost:3000')
})

