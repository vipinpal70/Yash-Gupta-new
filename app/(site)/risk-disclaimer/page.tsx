import LegalPage from "@/components/site/LegalPage";

export const metadata = { title: "Risk disclaimer" };

export default function RiskPage() {
  return (
    <LegalPage
      title="Risk disclaimer"
      updated="27 November 2026"
      intro="Trading is risky. Please read this before acting on anything you learn here."
      sections={[
        { h: "Educational content only", p: ["Everything on this website, in the mentorship programs, the community, the indicators and the videos is for education. None of it is financial, investment or tax advice, and none of it is a recommendation to buy or sell anything."] },
        { h: "High risk of loss", p: ["Trading cryptocurrencies, gold, forex, CFDs and other leveraged products carries a high risk of losing money quickly, and may not be suitable for you. You can lose more than you deposit with some products. Only trade with money you can afford to lose."] },
        { h: "Past performance", p: ["Figures such as indicator points captured describe past results over a stated period. Past performance does not guarantee future results, and results shown are not typical of every trader."] },
        { h: "Partners", p: ["Partner brokers and prop firms are independent companies. Yash Gupta may earn a commission when you open an account or buy a product through a partner link. Check each company’s terms and regulatory status before you sign up."] },
        { h: "Your responsibility", p: ["You are responsible for your own trading decisions. Consider seeking advice from an independent, licensed financial adviser."] },
      ]}
    />
  );
}
