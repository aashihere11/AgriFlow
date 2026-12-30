
import React, { useState } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import TemporaryDrawer from './Drawer';
import { useAuth } from '../context/AuthContext';
import axios from 'axios';

function Navbar({ rightContent }) {
  const navigate = useNavigate();
  const { user, setUser } = useAuth();
  const { pathname } = useLocation();

  const [locationLoading, setLocationLoading] = useState(false);

  const link = ["/"].includes(pathname);
  const drawer = ["/"].includes(pathname);

  const handleLocationUpdate = () => {
    if (!navigator.geolocation) {
      alert("GPS is not supported by your browser.");
      return;
    }

    setLocationLoading(true);

    navigator.geolocation.getCurrentPosition(
      async (position) => {
        try {
          const { latitude, longitude } = position.coords;

          const response = await axios.patch(
            `${import.meta.env.VITE_API_URL}/api/users/update/location`,
            {
              location: {
                type: "Point",
               longitude, 
               latitude
              }
            },
            { withCredentials: true }
          );

          if (response.data.success) {
            setUser(prev => ({
              ...prev,
              location: response.data.user.location
            }));

            alert("Delivery location updated successfully!");
          }
        } catch (error) {
          alert(
            error.response?.data?.message ||
            "Unable to update location."
          );
        } finally {
          setLocationLoading(false);
        }
      },
      () => {
        setLocationLoading(false);
        alert("Please allow GPS permission to continue.");
      },
      {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 60000
      }
    );
  };

  return (
    <>
      <nav className="bg-gradient-to-r from-[#e0f2fe] via-[#f0fdf4] to-[#fef3c7] flex items-center justify-between px-3 border-b border-gray-100 sticky top-0 z-10 h-24">

        <div className="flex items-center gap-4">
          {drawer && <TemporaryDrawer />}

          <Link to="/" className="flex-shrink-0">
            <img
              src="/media/logo.png"
              alt="AgriFlow"
              className="w-60 h-auto object-contain"
            />
          </Link>
        </div>

        <div className="hidden md:flex items-center gap-5">
          {link &&
            ["Home", "Products", "Farmers", "About"].map(item => (
              <span
                key={item}
                className="text-lg font-medium text-gray-500 cursor-pointer hover:text-[#2e8a48] transition-colors"
              >
                {item}
              </span>
            ))}
        </div>

        {rightContent ?? (
          user?.role === 'consumer' && (
            <div className="flex items-center gap-2">

              <button
                onClick={handleLocationUpdate}
                disabled={locationLoading}
                className="flex items-center gap-1 px-2 py-2 text-xs md:text-base font-medium text-[#1a5c2e] rounded-lg hover:bg-green-100 transition-colors disabled:opacity-50"
              >
                📍
                {locationLoading
                  ? "Updating..."
                  : "Update Location"}
              </button>

              <button
                onClick={() => navigate('/cart')}
                className="flex items-center px-2 py-2 text-xs md:text-base font-medium text-gray-500 rounded-lg hover:bg-black hover:text-white transition-colors text-nowrap"
              >
                🛒 Cart (2)
              </button>

            </div>
          )
        )}

      </nav>
    </>
  );
}

export default Navbar;
