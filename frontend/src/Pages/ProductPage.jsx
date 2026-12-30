import React, { useState, useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import ProductInfoCard from '../Components/ProductPage/ProductInfoCard';
import FarmerInfoCard from '../Components/ProductPage/FarmerInfocard';
import DeliveryInfoCard from '../Components/ProductPage/DeliveryInfoCard';
import ReviewSection from '../Components/ProductPage/ReviewSection';
import SimilarProducts from '../Components/ProductPage/SimilarProducts';
import axios from "axios";
import { getStockStatus } from '../utils/getStockStatus';
import CircularProgress from '@mui/material/CircularProgress';
import { getFreshnessBadge } from '../utils/getFreshnessBadge';
import SuccessToast from '../Components/SuccessToast';
import Navbar from '../Components/Navbar';



function ProductPage() {
    const [qty, setQty] = useState(1);
    const navigate = useNavigate();
    const [product, setProduct] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const { id } = useParams();
    const [showToast, setShowToast] = useState(false);
    const [toastMessage, setToastMessage] = useState('');
    const [reviews, setReviews] = useState([]);
    const handleQtyChange = (change) => {
        const availableStock = Math.max(0, Number(product?.stock) || 0);

        setQty((previousQty) => {
            if (availableStock === 0) return 0;

            return Math.min(availableStock, Math.max(1, previousQty + change));
        });
    };
    useEffect(() => {
        const fetchReviews = async () => {
            try {
                const response = await axios.get(`${import.meta.env.VITE_API_URL}/api/reviews/reviews/${id}`, { withCredentials: true });
                if (response.data.success) {
                    setReviews(response.data.reviews);
                }
            } catch (error) {
                console.error("Failed to fetch product", error);
            }
        }
         if (id) {
            fetchReviews();
        } 
    },[id]);
        
    useEffect(() => {
        const fetchProduct = async () => {
            setLoading(true);
            setError("");
            try {
                const response = await axios.get(
                    `${import.meta.env.VITE_API_URL}/api/products/products/${id}`,
                    { withCredentials: true }
                );

                if (response.data.success) {
                    const fetchedProduct = response.data.product;
                    setProduct(fetchedProduct);
                    setQty(Number(fetchedProduct.stock) > 0 ? 1 : 0);
                } else {
                    setError(response.data.message || "Product not found.");
                }
            } catch (error) {
                console.error("Failed to fetch product", error);
                setError(error.response?.data?.message || "Unable to load this product.");
            } finally {
                setLoading(false);
            }
        };

        if (id) {
            fetchProduct();
        } else {
            setLoading(false);
            setError("Product id is missing.");
        }
    }, [id]);


    const addToCart = async (productId, quantity = 1) => {
        try {
            const response = await axios.post(
                `${import.meta.env.VITE_API_URL}/api/cart/cart/add`,
                { productId, quantity },
                { withCredentials: true }
            );
            if (response.data.success) {
                setToastMessage(response.data.message || "Product added to cart successfully");
                setShowToast(true);

                setTimeout(() => {
                    setShowToast(false);
                }, 1000);

            };
        } catch (error) {
            console.error("Error adding to cart:", error.response?.data || error.message);
            throw error;
        }
    };


    if (loading) {
        return (
            <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh' }}>
                <CircularProgress size="3rem" aria-label="Loading…" sx={{ color: '#165b07' }} />
            </div>
        );
    }

    if (!product) {
        return <div className="min-h-screen flex items-center justify-center">{error || "Product not found."}</div>;
    }

    const stockInfo = getStockStatus(product.stock, product.unit);
    const badge = getFreshnessBadge(product.category, product.createdAt);

    return (
        <div className="min-h-screen bg-[#f4f7f4] ">

            <Navbar />


            <div className=' flex justify-center shrink grid md:grid-cols-3 grid-cols-1 gap-5 box-border  px-3 pt-5'>
                <SuccessToast message={toastMessage} onClose={() => setShowToast(false)} isOpen={showToast} showToast={showToast} />

                <div className='flex flex-col gap-3 shrink rounded-2xl flex items-center '>
                    <div className='flex shrink justify-center place-items-center border-2 border-[#eaf3de]  rounded-xl   bg-white' >
                        <img className="object-contain p-3" src={product.image.url} alt="img" />
                    </div>

                    <div className="flex gap-1 flex-wrap items-center">
                        <span className={`text-[10px] md:text-sm font-medium px-2 py-1 rounded-full bg-[#f0faf2] text-[#2e8a48] border border-[#a8e0b5] ${stockInfo.badgeClass}`}>
                            {stockInfo.label}
                        </span>
                        <span className={`inline-flex text-xs md:text-sm px-2 py-1 rounded-full border  ${badge.badgeClass}`}>
                            {badge.label}
                        </span>
                    </div>

                    <div className="hidden md:block bg-white border-2 border-dashed border-gray-400 rounded-xl p-5 ">
                        <p className="text-xl font-semibold tracking-widest text-gray-400 uppercase mb-2 m-0">
                            About this product
                        </p>
                        <p className="text-base text-gray-500 leading-relaxed m-0">{product.description}</p>
                    </div>
                </div>

                <div className='grid col-span-1 md:col-span-2 grid-rows-[1fr_0.3fr_0.5fr] shrink gap-1'>
                    {/* Product Info Card */}
                    <ProductInfoCard
                        qty={qty}
                        onQtyChange={handleQtyChange}
                        product={product}
                        addToCart={addToCart}
                    />

                    {/* Farmer Info Card */}
                    <FarmerInfoCard
                        product={product} />

                    {/* Farmer Info Card */}
                    <DeliveryInfoCard />

                </div>
            </div>

            {/* Review Section */}
            <div className=' mx-auto  p-3'>
                <ReviewSection reviews={reviews} product={product}/>
                <SimilarProducts productId={product._id} />
            </div>

        </div>
    );
}

export default ProductPage;
