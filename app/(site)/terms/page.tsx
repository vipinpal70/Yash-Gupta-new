import LegalPage from "@/components/site/LegalPage";

export const metadata = { title: "Terms of service", description: "The terms for using Yash Gupta’s website, your account, the 5X Traders community, the exclusive videos, the MTF indicators, cashback and mentorship." };

export default function TermsPage() {
  return (
    <LegalPage
      title="Terms of service"
      updated="28 November 2026"
      intro="The terms for using this website and your account, the 5X Traders community, the exclusive videos, the MTF indicators, cashback and the mentorship programs. By using any of them, you agree to these terms."
      sections={[
        {
          h: "Who we are",
          p: [
            "The Trader Circle (this website) and the services on it are run by Yash Gupta and his team (“we”, “us”). “You” means the person using the website or any of the services.",
            "The services are for education. Nothing we share is financial, investment or tax advice. Please read the risk disclaimer, which forms part of these terms.",
          ],
        },
        {
          h: "Your account",
          p: ["You log in with your email address and a one-time code we send you, or through Telegram. You agree to:"],
          list: [
            "use your own email address and keep access to it secure;",
            "give accurate details in your profile, such as your name and phone number;",
            "keep one account per person, and not share it or log in to anyone else’s;",
            "sign out of devices you no longer use. You can see and sign out your devices in My account.",
          ],
          after: ["We may suspend or close an account that is used to break these terms, abuse the services or harm other members."],
        },
        {
          h: "Broker accounts and eligibility",
          p: [
            "Some services are for clients of our partner brokers. You unlock them by connecting a broker account you opened under Yash Gupta’s partner link. We confirm with the broker that the account is yours and under our link, and we may check activity such as lots traded, account status or KYC status.",
            "The requirements for each service are shown on the website and in My account, and may change. If you stop meeting them, access may be paused or removed. You can usually get it back by meeting the requirements again.",
            "Each broker account, Telegram account and Discord account can belong to one person only.",
          ],
        },
        {
          h: "The 5X Traders community",
          p: ["Eligible members can join the private Discord server and Telegram group. Join links are personal and single-use."],
          list: [
            "Don’t share join links, invite people who haven’t verified, or repost what’s shared in the community elsewhere.",
            "Be respectful. Spam, scams, selling, signal reselling and harassment aren’t allowed.",
            "Members who stay inactive for a long time, or who no longer meet the requirements, may be removed. They can rejoin by verifying again.",
          ],
        },
        {
          h: "Exclusive videos",
          p: [
            "Eligible members receive the video lessons privately through our Telegram bot. The videos are for your personal use only. Recording, downloading, re-uploading, sharing or selling them is not allowed and may lead to removal without notice.",
            "We may limit how often a video can be sent again, and we may add, change or remove lessons at any time.",
          ],
        },
        {
          h: "MTF indicators",
          p: [
            "Eligible members can request access to the MTF indicators on TradingView. Access is given to the TradingView username you provide, is personal, and follows the same eligibility as the 5X Traders community.",
            "If you stop being eligible, access may be removed. Indicator results described on the website are past results and are not a promise of future performance.",
          ],
        },
        {
          h: "Cashback",
          p: ["Clients of eligible partner brokers (currently Elefin) can join cashback. By joining, you allow us to use your trading activity on that account to calculate it."],
          list: [
            "Cashback is a share of the commission your trading generates, as reported to us by the broker. It is credited to your cashback balance, usually daily.",
            "The share of the commission paid as cashback is set by us and may change. The minimum payout and the payout methods are shown on the cashback page and may change too.",
            "We may correct or reverse cashback if the broker corrects its data, a trade is cancelled, or the account is used for abuse, such as trading against yourself or using several accounts.",
            "Payout requests are reviewed before they are sent. You can cancel a request until it is sent.",
            "Crypto payouts can’t be reversed. You are responsible for giving a correct wallet address on the right network.",
          ],
          after: ["For prop firm challenges bought with a partner code, cashback is arranged with the team after purchase."],
        },
        {
          h: "Mentorship programs",
          p: [
            "Dates, format, location, seats and fees for each program are confirmed by the team before you join. Payment, refund and rescheduling terms for a program are shared with you at that time and apply in addition to these terms.",
          ],
        },
        {
          h: "Partner brokers and prop firms",
          p: [
            "Partner brokers and prop firms are independent companies with their own terms, and we don’t control their services. We may earn a commission when you open an account or buy through a partner link. Check each company’s terms and regulatory status before you sign up.",
          ],
        },
        {
          h: "Content and intellectual property",
          p: [
            "The website, videos, indicators, community posts, logos and other materials belong to Yash Gupta or are used with permission. You may use them for your own learning only. Don’t copy, resell or publish them without written permission.",
          ],
        },
        {
          h: "Fair use",
          p: ["Don’t try to access what you aren’t eligible for, use bots or scripts against the website, interfere with its security, or create accounts to get around a removal or a limit."],
        },
        {
          h: "Liability",
          p: [
            "The services are provided as they are, and we can’t promise they will always be available or free of errors. Trading decisions, and their results, are your own responsibility.",
            "To the extent the law allows, we are not liable for trading losses or for indirect losses arising from your use of the services.",
          ],
        },
        {
          h: "Changes to these terms",
          p: ["We may update these terms as the services change. The date at the top shows the latest version. If you keep using the services after a change, the updated terms apply."],
        },
      ]}
    />
  );
}
