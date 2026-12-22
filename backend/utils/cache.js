const redisClient = require('../config/redis');

const clearProductCache = async (productId = null, farmerId = null) => {
  if (productId) {
    await redisClient.del(`product:${productId}`);
  }
  if (farmerId) {
    await redisClient.del(`farmer:products:${farmerId}`);
  }

  const listKeys = await redisClient.keys("products:*");
  if (listKeys.length > 0) {
    await redisClient.del(listKeys);
  }

  const similarKeys = await redisClient.keys("similar:*");
  if (similarKeys.length > 0) {
    await redisClient.del(similarKeys);
  }
};

module.exports = clearProductCache;
