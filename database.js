const mongoose = require('mongoose');

mongoose.connect('mongodb://localhost:27017/EcommerceDB', {
    useNewUrlParser: true,
    useUnifiedTopology: true
});

var db = mongoose.connection;

db.on('error', function(err) {
    console.log('MongoDB connection error: ' + err);
});

db.once('open', function() {
    console.log('MongoDB connected successfully');
});

module.exports = db;
