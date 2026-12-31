import { photos } from "../assets/photos";

export type PlatformFeature = {
  id: string;
  title: string;
  description: string;
};

export type MembershipWorksStep = {
  step: string;
  title: string;
  description: string;
};

export type FeatureHero = {
  title: string;
  description: string;
  image: string;
  alt: string;
  objectPosition?: string;
};

export const membershipSocietyLead =
  "EliteTee is a curated golf community where serious golfers share rounds, discover great courses, and build trusted relationships through the game.";

export const platformFeatures: PlatformFeature[] = [
  {
    id: "feed",
    title: "Share Your Rounds",
    description:
      "Post photos, stories, and memorable golf experiences from wherever you play — with golfers who care about the game.",
  },
  {
    id: "discover",
    title: "Discover Great Courses",
    description:
      "Explore courses through member-posted rounds and recommendations as the community grows.",
  },
  {
    id: "community",
    title: "Connect With Serious Golfers",
    description:
      "Find golfers by club, destination or interest and message them directly.",
  },
  {
    id: "network",
    title: "Beyond the Round",
    description:
      "Get to know your playing partners. A shared interest in golf can grow into a friendship, a professional referral or a business partnership.",
  },
];

export const modernGolfer = {
  title: "Beyond the scorecard",
  lead: "EliteTee founder Jake Viera spent years caddying in Florida and the Hamptons. He built EliteTee for the conversations between shots.",
  description: "You might leave the 18th green with a regular Sunday game, a mentor in your field or someone you’d hire for your next project. Start with golf and let the relationship grow at its own pace.",
};

export const membershipWorksLead =
  "We review every application. Tell us where you play and what kind of golf you’re looking for.";

export const membershipWorksSteps: MembershipWorksStep[] = [
  {step:"01", title:"Apply", description:"Tell us about a course you know well or a place you’d like to play."},
  {step:"02", title:"Membership review", description:"We review your application and contact you by email about next steps."},
  {step:"03", title:"Set up your profile", description:"Once approved, add your home area, golf interests and upcoming destinations."},
  {step:"04", title:"Pick a round", description:"Search the game board or use Ask EliteTee to shortlist courses for your next trip."},
  {step:"05", title:"Reach out", description:"Send a member a specific question or propose a date to play."},
];

export const publicEarlyStageCopy = {
  earlyCommunity: "Private membership",
  memberAccessSoon: "Private member portal",
  applicationsReviewed: "Applications reviewed thoughtfully",
  iphonePrivateBeta: "Web access for approved members",
  approvedAccessChannels:
    "Membership is by approval. Applicants must be 18 or older.",
  activityGrows:
    "Club policies always apply. Membership does not guarantee private course access or tee times.",
} as const;

export const featureHeroes: FeatureHero[] = [
  {
    title: "Rounds worth sharing",
    description:
      "See golf experiences from members who take the game seriously — rounds, travel, and course discovery as the community grows.",
    image: photos.clubhouseSunsetLuxury,
    alt: "Golfer overlooking a coastal fairway at sunset",
    objectPosition: "center 50%",
  },
  {
    title: "Trust, by design",
    description:
      "Optional verification helps members recognize trusted profiles. Curated membership keeps the community focused on quality.",
    image: photos.clubhouseEveningLuxury,
    alt: "Clubhouse terrace at dusk with warm lighting",
    objectPosition: "center",
  },
];

export const memberStandardsLead =
  "EliteTee is built on respect for the game, authentic sharing, and trusted relationships.";

export const memberStandards: string[] = [
  "Share golf experiences in good faith — rounds, travel, courses, and the culture of the game.",
  "Treat fellow members with the courtesy expected on and off the course.",
  "Optional verification supports trust within a curated community of serious golfers.",
  "Ask before discussing business or sharing contact details. Respect a member’s decision to decline an invitation.",
];

export const navLinks = [
  { href: "#society", label: "Inside EliteTee" },
  { href: "#community", label: "Standards" },
  { href: "#membership", label: "Membership" },
  { href: "/login", label: "Sign In", className: "nav-link--login" },
];
