import React, { useState, useEffect } from 'react';
import InformationCards from '../Components/FarmerProfile/InformationCards.jsx';
import Modal from '../Components/FarmerProfile/Modal.jsx';
import InfoForm from '../Components/FarmerProfile/InfoForm.jsx';
import BankInfoForm from '../Components/FarmerProfile/BankInfoForm.jsx';
import { useAuth } from '../context/AuthContext';
import axios from 'axios';
import Navbar from '../Components/Navbar';

function FarmerProfilePage() {
  const { user, setUser } = useAuth();
  const [modalIsOpen, setModalIsOpen] = useState(false);
  const [modalType, setModalType] = useState(null);
  const [error, setError] = useState("");
  const [locationLoading, setLocationLoading] = useState(false);
  const [locationMessage, setLocationMessage] = useState("");
  const capitalizedWord = user.username.charAt(0).toUpperCase();


  const modalOpen = (type) => {
    setModalType(type);
    setModalIsOpen(true);
  }

  const closeModal = () => {
    setModalIsOpen(false);
    setModalType(null);
  };

  const modalTitles = {
    personal: "Edit Personal Info",
    bank: "Edit Bank Details",
  };

  // FarmerProfile.jsx
  const [form, setForm] = useState({
    // personal
    username: user.username,
    phone: user.phone,
    email: user.email,
    location: user.location?.address || "",

    // bank
    bankName: user.bankName || "",
    accountHolderName: user.accountHolderName || "",
    accountNumber: user.accountNumber || "",
    ifscCode: user.ifscCode || "",
    upiId: user.upiId || "",
  });

  useEffect(() => {
    if (user) {
      setForm({
        username: user.username || "",
        phone: user.phone || "",
        email: user.email || "",
        location: user.location?.address || "",
        bankName: user.bankName || "",
        accountHolderName: user.accountHolderName || "",
        accountNumber: user.accountNumber || "",
        ifscCode: user.ifscCode || "",
        upiId: user.upiId || "",
      });
    }
  }, [user]);


  const isValid = modalType === "personal"
    ? (form.username?.trim() && form.phone?.trim() && form.email?.trim() && form.location?.trim())
    : modalType === "bank"
      ? (form.ifscCode?.trim() && form.accountNumber?.trim() && form.bankName?.trim() && form.upiId?.trim()) && form.accountHolderName?.trim()
      : false;


  const handleChange = (e) => {
    setForm({ ...form, [e.target.name]: e.target.value });
    console.log(form);
    setError("");
  };

  const handleSave = async (e) => {
    e.preventDefault();

    try {
      const response = await axios.patch(
        `${import.meta.env.VITE_API_URL}/api/users/update/personal-info`,
        {
          ...form,
          location: {
            type: "Point",
            coordinates: user.location?.coordinates,
            address: form.location.trim()
          }
        },
        { withCredentials: true }
      );

      if (response.data.success) {
        setUser((prevUser) => ({
          ...prevUser,
          ...(response.data.updatedData || response.data.user)
        }));
        closeModal();
      }
    } catch (error) {
      setError(error.response?.data?.message || error.message || "Something went wrong!");
    }
  };


  const handleLocationUpdate = () => {
    if (!navigator.geolocation) {
      setLocationMessage("GPS is not supported by your browser.");
      return;
    }

    setLocationLoading(true);
    setLocationMessage("");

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
            setUser((prevUser) => ({
              ...prevUser,
              location: response.data.user.location
            }));

            setLocationMessage("Farm location updated successfully!");
          }
        } catch (error) {
          setLocationMessage(
            error.response?.data?.message || "Unable to update location."
          );
        } finally {
          setLocationLoading(false);
        }
      },
      () => {
        setLocationLoading(false);
        setLocationMessage("Please allow GPS permission to update location.");
      },
      {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 60000
      }
    );
  };

  if (!user) {
    return <div className="flex justify-center items-center h-screen">Loading profile...</div>;
  }

  return (<>
    <Navbar />
    <div className='min-h-screen  bg-[#f4f7f4] p-3'>


      <div className='flex items-center justify-center  gap-4 p-3 mb-4'>
        <div className='w-20  h-20 sm:w-30 sm:h-30 md:w-50 md:h-50 rounded-full flex items-center justify-center border-2
                border-black overflow-hidden flex-shrink-0 text-4xl md:text-7xl font-medium bg-[#808A54] text-white '>
          {capitalizedWord}
        </div>
        <div className='mt-3'>
          <p className="font-serif text-2xl sm:text-4xl md:text-8xl m-0 mb-1 text-nowrap">{user.username}</p>

          <div className='inline-flex px-2 py-1 items-center justify-center
                     text-white text-[8px] sm:text-base md:text-lg font-medium rounded-full bg-[#1a5c2e] text-nowrap '>
            Verified farmer✅
          </div>

        </div>

      </div>



      {/* FARM LOCATION */}
      <div className="max-w-xs text-center mr-auto bg-white border border-gray-200 rounded-xl p-2 mt-4">

        <p className=" text-sm md:text-xl font-semibold text-[#1a5c2e]">
          Update Location
        </p>

        <button
          type="button"
          onClick={handleLocationUpdate}
          disabled={locationLoading}
          className="!rounded-lg border border-[#2d6a4f] px-2 py-1 !text-xs font-semibold text-[#2d6a4f] transition hover:bg-[#e8f5eb] disabled:cursor-wait disabled:opacity-60"
        >
          {locationLoading ? 'Finding location…' : '⌖ Use my location'}
        </button>

        {locationMessage && (
          <p className="text-sm mt-3 text-gray-600">
            {locationMessage}
          </p>
        )}

      </div>


      {/* information cards */}
      <InformationCards modalOpen={modalOpen}
        user={user}
      />


      <Modal isOpen={modalIsOpen}
        error={error}
        onClose={closeModal}
        onSave={handleSave}
        isValid={isValid}
        title={modalTitles[modalType]}>
        {modalType === "personal" && <InfoForm data={form} onChange={handleChange} />}
        {modalType === "bank" && <BankInfoForm data={form} onChange={handleChange} />}
      </Modal>

    </div>
  </>);
}

export default FarmerProfilePage;
