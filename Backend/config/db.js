const mongoose = require("mongoose");
const mongodbUrl = "mongodb+srv://pallavimandal26082003_db_user:6TPkbRJmwmaSxrTN@rohanassignment.tvmownn.mongodb.net/?retryWrites=true&w=majority&appName=rohanAssignment";
const connectDb = () => {
    console.log("mongodb connected succesfully..")
    return mongoose.connect(mongodbUrl);
};

module.exports = { connectDb };


