const mongoose = require('mongoose');

const chatMessageSchema = new mongoose.Schema({
  matchId: {
    type: String,
    required: true,
    index: true
  },
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  userName: {
    type: String,
    required: true,
    trim: true
  },
  userRole: {
    type: String,
    enum: ['fan', 'admin'],
    default: 'fan'
  },
  text: {
    type: String,
    required: true,
    trim: true,
    maxlength: 300
  },
  createdAt: {
    type: Date,
    default: Date.now
  }
});

// Supports fast "latest 50 messages for match" queries without scanning the full collection.
chatMessageSchema.index({ matchId: 1, createdAt: -1 });

module.exports = mongoose.model('ChatMessage', chatMessageSchema);
