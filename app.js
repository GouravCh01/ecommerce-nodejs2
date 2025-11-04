const express = require('express');
const bodyParser = require('body-parser');
const path = require('path');
const dotenv = require('dotenv');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const cookieParser = require('cookie-parser');

const db = require('./database');
const Product = require('./models/Product');
const User = require('./models/User');
const Cart = require('./models/Cart');
const Order = require('./models/Order');

dotenv.config();
const app = express();
const PORT = process.env.PORT || 5000;

app.use(bodyParser.urlencoded({ extended: true }));
app.use(bodyParser.json());
app.use(cookieParser());
app.use(express.static(path.join(__dirname, 'public')));
app.set('view engine', 'ejs');

const SALT_ROUNDS = 10;
const JWT_SECRET = process.env.JWT_SECRET || 'supersecretkey';

// =========================
// MIDDLEWARE
// =========================
function isLoggedIn(req, res, next) {
    const token = req.cookies.token;
    if (!token) return res.status(401).send('You are not logged in');

    jwt.verify(token, JWT_SECRET, function(err, decoded) {
        if (err) return res.status(401).send('Invalid token');
        req.userId = decoded.userId;
        next();
    });
}

// =========================
// USER ROUTES
// =========================
app.post('/signup', async function(req, res) {
    try {
        const hashedPassword = await bcrypt.hash(req.body.password, SALT_ROUNDS);
        const newUser = new User({
            name: req.body.name,
            email: req.body.email,
            password: hashedPassword
        });
        const user = await newUser.save();
        const token = jwt.sign({ userId: user._id }, JWT_SECRET, { expiresIn: '1h' });
        res.cookie('token', token, { httpOnly: true });
        res.send('User created and logged in successfully');
    } catch (err) {
        console.log(err);
        res.status(500).send('Error creating user');
    }
});



app.post('/login', async function(req, res) {
    try {
        const user = await User.findOne({ email: req.body.email });
        if (!user) return res.status(400).send('Invalid email or password');

        const result = await bcrypt.compare(req.body.password, user.password);
        if (!result) return res.status(400).send('Invalid email or password');

        const token = jwt.sign({ userId: user._id }, JWT_SECRET, { expiresIn: '1h' });
        res.cookie('token', token, { httpOnly: true });
        res.send('Login successful. Welcome ' + user.name);
    } catch (err) {
        console.log(err);
        res.status(500).send('Error logging in');
    }
});

// Render login page
app.get('/login', function(req, res) {
    res.render('login'); // make sure login.ejs exists in views
});

// Render signup page
app.get('/signup', function(req, res) {
    res.render('signup'); // make sure signup.ejs exists in views
});


app.post('/logout', function(req, res) {
    res.clearCookie('token');
    res.send('Logged out successfully');
});

app.get('/profile', isLoggedIn, async function(req, res) {
    try {
        const user = await User.findById(req.userId);
        if (!user) return res.status(404).send('User not found');
        res.render('user-profile', { user: user });
    } catch (err) {
        console.log(err);
        res.status(500).send('Error fetching profile');
    }
});

app.post('/profile/update', isLoggedIn, async function(req, res) {
    try {
        const user = await User.findById(req.userId);
        if (!user) return res.status(404).send('User not found');

        user.name = req.body.name || user.name;
        user.email = req.body.email || user.email;

        if (req.body.password && req.body.password.trim() !== '') {
            user.password = await bcrypt.hash(req.body.password, SALT_ROUNDS);
        }

        await user.save();
        res.send('Profile updated successfully');
    } catch (err) {
        console.log(err);
        res.status(500).send('Error updating profile');
    }
});

// =========================
// PRODUCT ROUTES
// =========================
app.get('/', async function(req, res) {
    try {
        const products = await Product.find({});
        let user = null;

        const token = req.cookies.token;
        if (token) {
            try {
                const decoded = jwt.verify(token, JWT_SECRET);
                user = await User.findById(decoded.userId); // fetch full user info
            } catch (err) {
                user = null;
            }
        }

        res.render('index', { products: products, user: user });
    } catch (err) {
        console.log(err);
        res.send('Error loading products');
    }
});


app.get('/product/:id', async function(req, res) {
    try {
        const product = await Product.findById(req.params.id);
        if (!product) return res.send('Product not found');
        res.render('product-detail', { product: product });
    } catch (err) {
        console.log(err);
        res.send('Error fetching product');
    }
});

app.post('/add-product', async function(req, res) {
    try {
        const newProduct = new Product({
            name: req.body.name,
            price: req.body.price,
            description: req.body.description,
            image: req.body.image
        });
        await newProduct.save();
        res.redirect('/');
    } catch (err) {
        console.log(err);
        res.send('Error adding product');
    }
});

// =========================
// CART ROUTES
// =========================
app.post('/cart/add', isLoggedIn, async function(req, res) {
    try {
        const userId = req.userId;
        const productId = req.body.productId;
        const quantity = req.body.quantity || 1;

        let cart = await Cart.findOne({ userId });

        if (!cart) {
            cart = new Cart({ userId, products: [{ productId, quantity }] });
        } else {
            const index = cart.products.findIndex(p => p.productId.toString() === productId);
            if (index > -1) {
                cart.products[index].quantity += quantity;
            } else {
                cart.products.push({ productId, quantity });
            }
        }

        await cart.save();
        res.send('Cart updated successfully');
    } catch (err) {
        console.log(err);
        res.status(500).send('Error updating cart');
    }
});

app.get('/cart', isLoggedIn, async function(req, res) {
    try {
        const cart = await Cart.findOne({ userId: req.userId }).populate('products.productId');
        if (!cart || cart.products.length === 0) return res.send('Cart is empty');
        res.render('user-cart', { cart });
    } catch (err) {
        console.log(err);
        res.status(500).send('Error fetching cart');
    }
});

// =========================
// ORDER ROUTES
// =========================
app.post('/checkout', isLoggedIn, async function(req, res) {
    try {
        const cart = await Cart.findOne({ userId: req.userId }).populate('products.productId');
        if (!cart || cart.products.length === 0) return res.status(400).send('Cart is empty');

        let totalPrice = 0;
        const orderProducts = cart.products.map(item => {
            totalPrice += item.productId.price * item.quantity;
            return { productId: item.productId._id, quantity: item.quantity, price: item.productId.price };
        });

        const newOrder = new Order({
            userId: req.userId,
            products: orderProducts,
            totalPrice,
            status: 'Pending'
        });

        await newOrder.save();
        cart.products = [];
        await cart.save();

        res.send('Order placed successfully. Total: ' + totalPrice);
    } catch (err) {
        console.log(err);
        res.status(500).send('Error creating order');
    }
});

app.get('/orders', isLoggedIn, async function(req, res) {
    try {
        const orders = await Order.find({ userId: req.userId }).populate('products.productId');
        if (!orders || orders.length === 0) return res.send('No orders found');
        res.render('user-orders', { orders });
    } catch (err) {
        console.log(err);
        res.status(500).send('Error fetching orders');
    }
});

// =========================
// START SERVER
// =========================
app.listen(PORT, function() {
    console.log('Server running on port ' + PORT);
});
