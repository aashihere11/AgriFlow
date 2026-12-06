
const mongoose = require("mongoose");

const userSchema = new mongoose.Schema({

  username: {
    type: String,
    required: true
  },

  email: {
    type: String,
    required: true,
    unique: true
  },

  password: {
    type: String,
    required: true
  },

  role: {
    type: String,
    enum: ["farmer", "consumer"],
    default: "consumer"
  },

  phone: {
    type: String
  },

  // GPS Location
  location: {
    type: {
      type: String,
      enum: ["Point"],
      default: "Point"
    },
    coordinates: {
      type: [Number],
      default: undefined
    },
    address: {
      type: String,
      default: ""
    }
  },

  locationUpdatedAt: {
    type: Date,
    default: null
  },

  // Profile
  isProfileComplete: {
    type: Boolean,
    default: false
  },

  hasSeenWelcomeModal: {
    type: Boolean,
    default: false
  },

  // Bank Details
  bankName: {
    type: String,
    default: ""
  },

  accountHolderName: {
    type: String,
    default: ""
  },

  accountNumber: {
    type: String,
    default: ""
  },

  ifscCode: {
    type: String,
    default: ""
  },

  upiId: {
    type: String,
    default: ""
  }

}, {
  timestamps: true
});

// Nearby farmer search
userSchema.index({ location: "2dsphere" });

module.exports = userSchema;
