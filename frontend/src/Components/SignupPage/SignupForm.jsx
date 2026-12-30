import React, { useState } from 'react';
import RoleSelector from './RoleSelector';
import InputField from './InputField';
import SocialButtons from './SocialButtons';
import axios from 'axios';
import { useNavigate } from "react-router-dom";
import { useAuth } from '../../context/AuthContext';

export default function SignupForm() {
  const [role, setRole] = useState('consumer');
  const [error, setError] = useState("");
  const [isLocating, setIsLocating] = useState(false);
  const [locationStatus, setLocationStatus] = useState("");
  const [coordinates, setCoordinates] = useState(null);

  const navigate = useNavigate();
  const { refreshUser } = useAuth();

  const [formData, setFormData] = useState({
    username: "",
    email: "",
    password: "",
    phone: "",
    location: "",
  });

  const handleChange = (e) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
  };

  // Get GPS coordinates
  const getGPSLocation = () => {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) {
        reject(new Error("Location is not supported by this browser."));
        return;
      }

      navigator.geolocation.getCurrentPosition(
        ({ coords }) => {
          resolve([coords.longitude, coords.latitude]);
        },
        (locationError) => {
          reject(new Error(
            locationError.code === 1
              ? "Location permission denied. Please allow location access to signup."
              : "Unable to get your location. Please try again."
          ));
        },
        {
          enableHighAccuracy: true,
          timeout: 10000,
          maximumAge: 300000
        }
      );
    });
  };

  // Optional button to capture location before signup
  const useMyLocation = async () => {
    try {
      setIsLocating(true);
      setLocationStatus("Finding your location...");

      const gpsCoordinates = await getGPSLocation();

      setCoordinates(gpsCoordinates);
      setLocationStatus("GPS location captured successfully.");
    } catch (err) {
      setLocationStatus(err.message);
    } finally {
      setIsLocating(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    setError("");

    try {
      setIsLocating(true);

      // If coordinates are not already captured, get them now
      let userCoordinates = coordinates;

      if (!userCoordinates) {
        setLocationStatus("Getting your GPS location...");
        userCoordinates = await getGPSLocation();
        setCoordinates(userCoordinates);
      }

      const response = await axios.post(
        `${import.meta.env.VITE_API_URL}/api/users/create-user`,
        {
          ...formData,
          role,

          location: {
            type: "Point",
            coordinates: userCoordinates,
            address: role === "farmer"
              ? formData.location.trim()
              : ""
          }
        },
        { withCredentials: true }
      );

      if (response.data.success) {
        await refreshUser();
        navigate("/", { replace: true });
      }

    } catch (err) {
      setError(
        err.response?.data?.message ||
        err.message ||
        "Something went wrong"
      );
    } finally {
      setIsLocating(false);
    }
  };

  return (
    <div className="lg:w-1/2 flex flex-col justify-center p-4">

      <div className="mb-3">
        <p className="text-base md:text-4xl font-bold text-gray-900 m-0">
          Create an Account
        </p>
        <p className="text-xs md:text-sm text-gray-500 mt-1 m-0">
          Join AgriFlow today for fresh, organic farm produce.
        </p>
      </div>

      <RoleSelector role={role} setRole={setRole} />

      <SocialButtons />

      <div className="relative flex items-center justify-center mb-6">
        <div className="border-t border-gray-300 w-full"></div>
        <span className="bg-agriBg px-3 text-[11px] font-medium text-gray-400 tracking-wider uppercase absolute">
          or email
        </span>
      </div>

      {error && (
        <p className="text-red-500 font-medium text-xs md:text-base">
          {error}
        </p>
      )}

      <form onSubmit={handleSubmit} className="space-y-3" noValidate>

        <InputField
          label="Full Name"
          name="username"
          placeholder="User Name"
          value={formData.username}
          onChange={handleChange}
          icon="👤"
        />

        <div className="flex items-center gap-2">
          <InputField
            label="Email Address"
            type="email"
            name="email"
            placeholder="Email"
            value={formData.email}
            onChange={handleChange}
            icon="✉️"
          />

          <InputField
            label="Phone Number"
            type="tel"
            name="phone"
            placeholder="Phone No."
            value={formData.phone}
            onChange={handleChange}
            icon="📱"
          />
        </div>

        {/* GPS Location for BOTH roles */}
        <div className="space-y-2">

          <div className="flex items-center justify-between gap-2">
            <label className="block text-xs md:text-base font-semibold text-gray-700">
              {role === "farmer" ? "Farm Location" : "Your Location"}
            </label>

            <button
              type="button"
              onClick={useMyLocation}
              disabled={isLocating}
              className="rounded-lg border border-[#2d6a4f] px-2.5 py-1 text-xs font-semibold text-[#2d6a4f] transition hover:bg-[#e8f5eb] disabled:opacity-60"
            >
              {isLocating ? "Finding location..." : "⌖ Use my location"}
            </button>
          </div>

          {role === "farmer" && (
            <input
              type="text"
              name="location"
              placeholder="Farm address, village or city"
              value={formData.location}
              onChange={handleChange}
              className="w-full rounded-xl border border-gray-300 bg-white py-2.5 px-3 text-xs outline-none focus:ring-2 focus:ring-[#40916c] md:text-base"
            />
          )}

          {locationStatus && (
            <p className="text-[11px] text-gray-500 md:text-xs">
              {locationStatus}
            </p>
          )}

          {coordinates && (
            <p className="text-xs text-green-700">
              ✓ GPS coordinates captured
            </p>
          )}

        </div>

        <InputField
          label="Password"
          type="password"
          name="password"
          placeholder="Password"
          value={formData.password}
          onChange={handleChange}
          icon="🔒"
        />

        {/* Terms Checkbox */}
        <div className="flex items-center gap-2 pt-1">
          <input
            type="checkbox"
            id="terms"
            className="mt-1 h-4 w-4 text-[#2d6a4f] border-gray-300 rounded cursor-pointer"
          />

          <label htmlFor="terms" className="text-xs md:text-base text-gray-600 leading-tight">
            I agree to the{" "}
            <a href="#terms" className="text-[#2d6a4f] font-semibold hover:underline">
              Terms of Service
            </a>{" "}
            and{" "}
            <a href="#privacy" className="text-[#2d6a4f] font-semibold hover:underline">
              Privacy Policy
            </a>.
          </label>
        </div>

        {/* Submit Button */}
        <button
          type="submit"
          disabled={isLocating}
          className="w-full bg-[#2d6a4f] hover:bg-[#1b4332] text-white font-semibold py-3 px-4 rounded-xl shadow-md hover:shadow-lg transition-all duration-200 text-sm mt-2 disabled:opacity-60"
        >
          {isLocating
            ? "Getting location..."
            : role === "farmer"
              ? "Register as Farmer"
              : "Create Consumer Account"}
        </button>

      </form>

      <p className="text-center text-xs md:text-base text-[#52b788] mt-5">
        Already have an account?{" "}
        <a href="#login" className="font-semibold text-[#2d6a4f] hover:underline">
          Sign In
        </a>
      </p>

    </div>
  );
}
