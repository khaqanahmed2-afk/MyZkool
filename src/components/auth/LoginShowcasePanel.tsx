import React from "react";
import { Link } from "react-router-dom";
import { MyZkoolLogo } from "../common/MyZkoolLogo";
import { ASSETS } from "../../assets";

export const LoginShowcasePanel: React.FC = () => {
  return (
    <div className="hidden lg:flex w-full lg:w-[47%] bg-white lg:border-r lg:border-[#E8EFF8] p-10 xl:p-12 flex-col justify-between gap-8">
      {/* Top Brand Logo & Copy */}
      <div className="space-y-6">
        <Link
          to="/"
          className="inline-flex items-center group w-fit focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#155DFC] rounded-lg"
          title="Return to MyZkool Home"
        >
          <MyZkoolLogo
            size={36}
            showText={true}
            textColor="dark"
            textClassName="text-[24px]"
          />
        </Link>

        <div className="space-y-3.5 pt-1">
          <h1 className="text-[36px] xl:text-[40px] font-bold font-heading text-[#0B1B3F] leading-[1.16] tracking-[-0.02em]">
            All Your School Management in One Place.
          </h1>
          <p className="text-[16px] xl:text-[17px] font-normal text-[#64748B] leading-[1.55] max-w-[440px]">
            Manage admissions, attendance, fees, academics, and your school
            website with one simple platform.
          </p>
        </div>
      </div>

      {/* Clean Laptop Mockup with Actual Product Screenshot */}
      <div className="relative w-full max-w-[460px] mx-auto pt-2">
        {/* Subtle soft pastel-blue backdrop behind laptop */}
        <div
          className="absolute inset-x-6 -top-4 bottom-2 rounded-full bg-[#EFF6FF] pointer-events-none"
          aria-hidden="true"
        />

        <div className="relative z-10">
          <div className="bg-[#0B1220] rounded-t-[14px] p-[7px] border border-slate-800 shadow-[0_18px_36px_rgba(11,27,63,0.14)]">
            <div className="flex justify-center mb-1.5">
              <span
                className="w-1.5 h-1.5 rounded-full bg-slate-600"
                aria-hidden="true"
              />
            </div>
            <div className="rounded-[6px] overflow-hidden bg-white aspect-[880/518]">
              <picture>
                <source
                  srcSet={ASSETS.LOGIN.LAPTOP_SCREEN_AVIF}
                  type="image/avif"
                />
                <img
                  src={ASSETS.LOGIN.LAPTOP_SCREEN}
                  alt="MyZkool School Administration Dashboard preview"
                  width={880}
                  height={518}
                  loading="eager"
                  decoding="async"
                  className="w-full h-full object-cover object-top block"
                />
              </picture>
            </div>
          </div>
          {/* Laptop Base */}
          <div className="relative h-[10px] -mx-[3%] bg-gradient-to-b from-[#E2E8F0] via-[#CBD5E1] to-[#94A3B8] rounded-b-[10px] shadow-[0_8px_18px_rgba(11,27,63,0.12)]">
            <div className="absolute top-0 left-1/2 -translate-x-1/2 w-14 h-[3px] bg-[#94A3B8] rounded-b-sm" />
          </div>
        </div>
      </div>
    </div>
  );
};

export default LoginShowcasePanel;
