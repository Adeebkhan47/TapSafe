import Navbar from "@/components/landing/Navbar";
import Hero from "@/components/landing/Hero";
import FeaturesSection from "@/components/landing/FeaturesSection";
import HowItWorksSection from "@/components/landing/HowItWorksSection";
import ThreatDashboard from "@/components/landing/ThreatDashboard";
import Statistics from "@/components/landing/Statistics";
import FAQSection from "@/components/landing/FAQSection";
import Footer from "@/components/landing/Footer";
export default function Home() {
  return (
    <div className="min-h-screen bg-white text-[#101D36] selection:bg-[#1463FF]/20 selection:text-[#1463FF]">
      {/* Navigation Bar */}
      <Navbar />

      <main>
        {/* Hero Section */}
        <Hero />

        {/* Feature Cards Grid */}
        <FeaturesSection />

        {/* How It Works Workflow */}
        <HowItWorksSection />

        {/* Real-Time Protection Split Section */}
        <ThreatDashboard />

        {/* Platform Statistics */}
        <Statistics />

        {/* FAQ Section */}
        <FAQSection />
      </main>

      {/* Footer */}
      <Footer />
    </div>
  );
}
