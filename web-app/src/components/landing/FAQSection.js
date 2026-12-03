"use client";

import { motion } from "framer-motion";
import FAQAccordion from "./FAQAccordion";

export default function FAQSection() {
  const faqItems = [
    {
      question: "What is TapSafe and how does it work?",
      answer:
        "TapSafe is a web-based phishing investigation and containment platform. It extracts URLs from pasted messages, links, and QR codes, evaluates structural, brand-impersonation, and social-engineering signals, and lets you inspect synthetic lab pages inside a disposable remote browser worker.",
    },
    {
      question: "Does a 'No known indicators' verdict guarantee a site is safe?",
      answer:
        "No. An absence of known indicators means no checked rules or signals triggered—it is not a safety guarantee. Always verify the domain before entering credentials or sensitive data.",
    },
    {
      question: "How does TapSafe's disposable browser sandbox protect me?",
      answer:
        "Instead of opening untrusted content in your regular browser tab, TapSafe launches a fresh ephemeral headless worker outside your browser session, blocking form submissions, downloads, popups, clipboard/device permissions, and private-network egress.",
    },
    {
      question: "Is my pasted message text stored?",
      answer:
        "No. Raw message content is processed locally and is not retained by default. Sensitive query parameters and tokens are redacted in exported evidence reports.",
    },
  ];

  return (
    <section id="faq" className="py-20 lg:py-24 bg-white border-t border-[#E5ECF5]">
      <div className="mx-auto max-w-[1240px] px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          
          {/* Left Column: Heading & Subtitle */}
          <motion.div 
            initial={{ opacity: 0, x: -20 }}
            whileInView={{ opacity: 1, x: 0 }}
            viewport={{ once: true, amount: 0.3 }}
            transition={{ duration: 0.6, ease: "easeOut" }}
            className="lg:col-span-5 flex flex-col justify-start"
          >
            <div className="inline-flex items-center gap-1.5 self-start rounded-full bg-[#F0F6FE] border border-[#E5ECF5] px-3.5 py-1 text-[11px] font-bold tracking-wider uppercase text-[#1463FF] mb-4">
              FAQ
            </div>
            <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[#101D36] leading-[1.18]">
              Frequently Asked Questions
            </h2>
            <p className="mt-3.5 text-sm sm:text-base text-[#64748B] leading-relaxed max-w-sm">
              Everything you need to know about TapSafe.
            </p>
          </motion.div>

          {/* Right Column: 4 Accordion Questions */}
          <div className="lg:col-span-7">
            <FAQAccordion items={faqItems} />
          </div>

        </div>
      </div>
    </section>
  );
}
