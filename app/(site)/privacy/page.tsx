import LegalPage from "@/components/site/LegalPage";

export const metadata = { title: "Privacy policy", description: "What Yash Gupta’s website collects when you use your account, the 5X Traders community, the exclusive videos, the MTF indicators and cashback, and how it’s used." };

export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy policy"
      updated="28 November 2026"
      intro="What we collect when you use this website and your account, the 5X Traders community and its bot, the exclusive videos, the MTF indicators and cashback, and how we use and protect it."
      sections={[
        {
          h: "What we collect",
          p: ["Only what the services need. Depending on what you use:"],
          list: [
            "Account: your email address, and the name and phone number you add to your profile.",
            "Broker accounts you connect: the account identifier (such as your Elefin email, XM MT5 account ID or CoinSwitch client ID) and what the broker shares with us as its partner, such as lots traded, account status and KYC status.",
            "Telegram and Discord: your user ID and username when you connect them or join the community.",
            "MTF indicators: the TradingView username you ask us to give access to.",
            "Cashback: your balance and history, and the wallet address and phone number you give for each payout.",
            "Support: the tickets you raise and the images you attach, and your Ask AI questions with the AI’s answers.",
            "Activity and security: sign-ins, connected devices, IP address and browser information, and a log of actions on your account.",
          ],
        },
        {
          h: "How we use it",
          list: [
            "to log you in, keep your account secure and stop abuse;",
            "to check your eligibility with partner brokers and give you access to the community, the videos and the indicators;",
            "to deliver what you asked for on Telegram and Discord, and send sign-in codes by email;",
            "to calculate, credit and pay out cashback, and create your cashback certificate;",
            "to answer your support tickets and Ask AI questions;",
            "to contact you about your account, a request you made or a program you joined.",
          ],
          after: ["We don’t sell your data, and we don’t use it for advertising."],
        },
        {
          h: "What others can see",
          p: [
            "Your name may appear on public pages such as a leaderboard. Your email address, phone number and other contact details are kept private and are never shown publicly.",
          ],
        },
        {
          h: "Who we share it with",
          list: [
            "Partner brokers, only to confirm that your account is yours and under our partner link, and to receive the trading data used for eligibility and cashback.",
            "Telegram and Discord, to add you to the community and deliver messages and videos.",
            "TradingView, where we add your username to the indicators you’re given access to.",
            "Our AI provider, for the questions you ask in Ask AI and any images you attach there, only to generate the answers. Support tickets are answered by our team, not by AI.",
            "Service providers that run the website for us, such as hosting and email delivery, only as needed to provide the service.",
            "Authorities, if the law requires it.",
          ],
        },
        {
          h: "Cookies",
          p: [
            "We use one essential cookie to keep you signed in. It can’t be read by other websites. We don’t use advertising or tracking cookies.",
          ],
        },
        {
          h: "How we protect it",
          p: [
            "Your data is stored on secured servers, and access is limited to the team members who need it. Sign-in codes expire after a short time, and you can see and sign out your devices in My account.",
          ],
        },
        {
          h: "How long we keep it",
          p: [
            "For as long as you use the services, and afterwards only as long as needed for records, cashback and payout history, security and legal obligations. You can ask us to delete your data at any time.",
          ],
        },
        {
          h: "Your choices",
          list: [
            "View and edit your name and phone number in My account.",
            "Ask us for a copy of your data, or to correct or delete it, by messaging the team.",
            "Leave the community or block a bot to stop its messages.",
          ],
          after: ["Deleting your data ends your access to the services that depend on it, and some records, such as completed payouts, may need to be kept."],
        },
        {
          h: "Changes to this policy",
          p: ["We may update this policy as the services change. The date at the top shows the latest version."],
        },
      ]}
    />
  );
}
