const express = require("express");
const authenticate = require("../middleware/authenticate");
const Review = require("../Models/Review.js");
const Product = require("../Models/Product.js");
const Order = require("../Models/Order.js");
const router = express.Router();

router.get("/reviews/:id", authenticate, async (req, res) => {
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

router.post("/createOrUpdateReview", authenticate, async (req, res) => {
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

module.exports = router;
