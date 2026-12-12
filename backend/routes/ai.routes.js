const express = require("express");
const multer = require("multer");
const authenticate = require("../middleware/authenticate");
const {
  generateDescription,
  analyzeProductImage,
} = require("../services/ai.services");

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage() });

router.post("/analyze-product-image", authenticate, upload.single("image"), async (req, res) => {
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


router.post("/generate-description", authenticate, async (req, res) => {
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
});

module.exports = router;
