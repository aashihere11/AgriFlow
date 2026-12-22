const mongoose = require("mongoose");
const express = require("express");
const authenticate = require("../middleware/authenticate.js");
const Product = require("../Models/Product.js");
const User = require("../Models/User.js");
const Review = require("../Models/Review.js");
const Cart = require("../Models/Cart.js")
const { toFile } = require("@imagekit/nodejs");
const multer = require("multer");
const { imagekit } = require("../config/client.js");
const redisClient = require('../config/redis');
const clearProductCache = require("../utils/cache");


const router = express.Router();
const upload = multer({ storage: multer.memoryStorage() });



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

router.get('/farmer/:farmerId', authenticate, async (req, res) => {
  try {
    const { farmerId } = req.params;
    const cacheKey = `farmer:products:${farmerId}`

    const cachedProducts = await redisClient.get(cacheKey);
    if (cachedProducts) {
      console.log('⚡ Serving from Redis Cache');
      return res.status(200).json({
        success: true,
        source: 'cache',
        products: JSON.parse(cachedProducts),
      });
    }
    // Database se us farmer ke saare products dhoondo
    const products = await Product.find({ farmer: farmerId });

    if (!products || products.length === 0) {
      return res.status(404).json({ message: "No products found for this farmer." });
    }
    await redisClient.setEx(cacheKey, 3600, JSON.stringify(products));

    res.status(200).json({ success: true, products });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});


router.patch('/product/edit/:id', authenticate, upload.single("image"), async (req, res) => {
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

    await clearProductCache(id, updatedProduct.farmer);

    res.status(200).json({
      success: true,
      message: "Product successfully updated ✨",
      updatedProduct
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

router.delete('/product/delete/:id', authenticate, async (req, res) => {
  try {
    const { id } = req.params;

    const deletedProduct = await Product.findByIdAndDelete(id);


    if (!deletedProduct) {
      return res.status(404).json({ success: false, message: "Product Not Found" });
    }
    await clearProductCache(id, deletedProduct.farmer);

    await Cart.updateMany(
      {},
      { $pull: { items: { product: id } } }
    );

    await Review.deleteMany({ product: id });

    if (deletedProduct.image && deletedProduct.image.fileId) {
      await imagekit.files.delete(deletedProduct.image.fileId);
    }

    res.status(200).json({ success: true, message: "Product successfully deleted  🗑️" });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});



router.post(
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

      await clearProductCache(null, req.user._id);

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
router.get('/products/:id/similar', authenticate, async (req, res) => {
  try {
    const { id: productId } = req.params;

    if (!mongoose.isValidObjectId(productId)) {
      return res.status(400).json({ success: false, message: "Invalid product id" });
    }
    const cacheKey = `similar:${productId}`

    const cachedSimilar = await redisClient.get(cacheKey);
    if (cachedSimilar) {
      console.log(`⚡ Serving Product Detail from Cache [${cacheKey}]`);
      return res.status(200).json({
        success: true,
        source: "cache",
        product: JSON.parse(cachedProduct)
      });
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

    await redisClient.setEx(cacheKey, 3600, JSON.stringify(product));

    return res.status(200).json({ success: true, products });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Unable to fetch similar products" });
  }
});

// GET one product by id
router.get('/products/:id', async (req, res) => {
  try {
    const { id: productId } = req.params;

    if (!mongoose.isValidObjectId(productId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid product id"
      });
    }
    const cacheKey = `product:${productId}`;

    const cachedProduct = await redisClient.get(cacheKey);
    if (cachedProduct) {
      console.log(`⚡ Serving Product Detail from Cache [${cacheKey}]`);
      return res.status(200).json({
        success: true,
        source: "cache",
        product: JSON.parse(cachedProduct)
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

    await redisClient.setEx(cacheKey, 3600, JSON.stringify(product));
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
router.get("/products", authenticate, async (req, res) => {
  try {
    const user = req.user;
    const category = req.query.category ? req.query.category.toLowerCase() : "all";
    const cacheKey = `products:${user.role}:${user._id}:${category}`;

    const cachedProducts = await redisClient.get(cacheKey);

    if (cachedProducts) {
      console.log('⚡ Serving from Redis Cache');
      return res.status(200).json({
        success: true,
        source: 'cache',
        products: JSON.parse(cachedProducts),
      });
    }

    const filter = {};

    if (user.role === "farmer") {
      // Farmer: only own products
      filter.farmer = user._id;
    } else if (req.user.role === "consumer") {
      const consumer = await User.findById(user._id);
      const coordinates = consumer.location?.coordinates;
      const nearbyFarmerIds = await getNearbyFarmerIds(coordinates);
      filter.farmer = {
        $in: nearbyFarmerIds
      }
    };


    if (category && category.toLowerCase() !== "all") {
      filter.category = category;
    }
    const products = await Product.find(filter).populate('farmer', 'username location');
    await redisClient.setEx(cacheKey, 3600, JSON.stringify(products));
    res.status(200).json({
      success: true,
      products
    });

  } catch (error) {
    console.error("Error fetching products:", error);
    res.status(500).json({ success: false, message: "Server Error" });
  }
});


module.exports = router;
