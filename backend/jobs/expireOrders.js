const cron = require('node-cron');
const mongoose = require('mongoose');
const Order = require('../Models/Order');
const Product = require('../Models/Product');
const clearProductCache  = require('../utils/cache');

cron.schedule('*/5 * * * *', async () => {
    try {
        console.log("Cron running", new Date().toLocaleTimeString());
        const expired = await Order.find({
            paymentStatus: 'Pending',
            expiresAt: { $lt: new Date() }
        }).select('_id');

        for (const { _id } of expired) {
            const session = await mongoose.startSession();

            try {
                let order;
                await session.withTransaction(async () => {
                    order = await Order.findOneAndUpdate(
                        { _id, paymentStatus: 'Pending' },
                        { paymentStatus: 'Failed', overallStatus: 'Cancelled' },
                        { session, new: true }
                    );

                    if (!order) return;
                    for (const item of order.orderItems) {
                        await Product.updateOne(
                            { _id: item.product },
                            { $inc: { stock: item.quantity } },
                            { session }
                        );
                    }
                });

                if (order) {
                    for (const i of order.orderItems) await clearProductCache(i.product, i.farmer);
                }
            } catch (err) {
                console.error("Could not expire order", _id, err);
            } finally {
                await session.endSession();
            }
        }
    } catch (error) {
        console.error("Expiry job failed:", error);
    }
});

module.exports
