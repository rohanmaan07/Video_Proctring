const express=require ("express");
const cors=require ("cors");
const app=express();


app.use(express.json());
app.use(cors({
  origin: "http://localhost:5173",
  credentials: true,
}));

app.get("/",(req,res)=>{
    return res.status(200).send({message:"Connection Succesfully..",status:true});
})

module.exports=app;