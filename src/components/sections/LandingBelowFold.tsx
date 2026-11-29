import React, { useEffect } from "react";
import { SolutionsSection } from "./SolutionsSection";
import { DashboardPreview } from "./DashboardPreview";
import { Features } from "./Features";
import { ModuleDeepDives } from "./ModuleDeepDives";
import { SecuritySection } from "./SecuritySection";
import { HowItWorks } from "./HowItWorks";
import { Roadmap } from "./Roadmap";
import { Pricing } from "./Pricing";
import { FAQ } from "./FAQ";
import { ContactSection } from "./ContactSection";
import { FinalCTA } from "./FinalCTA";

export interface LandingBelowFoldProps {
  onOpenDemo: (plan?: string) => void;
}

export const LandingBelowFold: React.FC<LandingBelowFoldProps> = ({
  onOpenDemo,
}) => {
  useEffect(() => {
    const hash = window.location.hash.replace(/^#/, "");
    if (hash) {
      requestAnimationFrame(() => {
        document.getElementById(hash)?.scrollIntoView();
      });
    }
  }, []);

  return (
    <>
      <div className="below-fold-section">
        <SolutionsSection onOpenDemo={() => onOpenDemo()} />
      </div>

      <div className="below-fold-section">
        <DashboardPreview onOpenDemo={() => onOpenDemo()} />
      </div>

      <div className="below-fold-section">
        <Features />
      </div>

      <div className="below-fold-section">
        <ModuleDeepDives onOpenDemo={() => onOpenDemo()} />
      </div>

      <div className="below-fold-section">
        <SecuritySection />
      </div>

      <div className="below-fold-section">
        <HowItWorks />
      </div>

      <div className="below-fold-section">
        <Roadmap />
      </div>

      <div className="below-fold-section">
        <Pricing onOpenDemo={onOpenDemo} />
      </div>

      <div className="below-fold-section">
        <FAQ />
      </div>

      <div className="below-fold-section">
        <ContactSection />
      </div>

      <div className="below-fold-section">
        <FinalCTA onOpenDemo={() => onOpenDemo()} />
      </div>
    </>
  );
};

export default LandingBelowFold;
