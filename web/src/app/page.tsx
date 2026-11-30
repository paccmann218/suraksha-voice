import { Architecture } from "@/components/landing/Architecture";
import { Footer } from "@/components/landing/Footer";
import { Hero } from "@/components/landing/Hero";
import { HowItWorks } from "@/components/landing/HowItWorks";
import { Nav } from "@/components/landing/Nav";
import { Statement } from "@/components/landing/Statement";
import { WatchScene } from "@/components/landing/WatchScene";

export default function LandingPage() {
  return (
    <main className="relative">
      <Nav />
      <Hero />

      <Statement
        eyebrow="The problem"
        lines={[
          "The form is in English.",
          "Her eyes and fingers are tired.",
          "Her doctor gets “sab theek hai”.",
        ]}
        note="Four in ten elderly BP patients in India skip doses, and the symptoms in between visits are never written down. Every tool asks her to type, tap or fill a form. Suraksha only asks her to talk."
      />

      <HowItWorks />
      <Architecture />
      <WatchScene />

      <Statement
        eyebrow="Why voice"
        lines={["She can say it.", "She can't type it.", "So the voice is the product."]}
      />

      <Footer />
    </main>
  );
}
