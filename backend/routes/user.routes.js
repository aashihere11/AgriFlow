const express = require("express");
const authenticate = require("../middleware/authenticate.js");
const User = require("../Models/User.js");
const Withdraw = require("../Models/Withdraw.js");
const jwt = require('jsonwebtoken');
const bcrypt = require("bcryptjs");
const cookieParser = require("cookie-parser");

const router = express.Router();


router.post("/create-user", async (req, res) => {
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

router.post("/login", async (req, res) => {
    try {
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
    } catch (error) {
        return res.status(500).json({ message: "Server error" });
    }
});

router.post("/logout", authenticate, async(req, res) => {
    try {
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
    } catch (error) {
        return res.status(400).json({
            success: false,
            message: "unable to logout!"
        });
    }

});

router.patch("/update/personal-info", authenticate, async (req, res) => {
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

router.get("/me", authenticate, async (req, res) => {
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

router.patch("/update/location", authenticate, async (req, res) => {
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
                        coordinates: [latitude, longitude],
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

router.get('/my-withdrawals', authenticate, async (req, res) => {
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

router.post('/withdrawals', authenticate, async (req, res) => {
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

router.patch("/users/update-welcome-status", authenticate, async (req, res) => {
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


module.exports = router;