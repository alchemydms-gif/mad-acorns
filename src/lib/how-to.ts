// Family how-to copy. Edit the sentences here. Screenshots live in public/how-to/.
// Regenerate them with `npm run howto:screenshots` (local app, test stand-ins, no paid calls).

export const HOW_TO_SHOT = { width: 780, height: 1688 } as const;

export type HowToImage = {
  src: string;
  alt: string;
  caption: string;
  width: number;
  height: number;
};

export type HowToTopic = {
  id: string;
  title: string;
  steps: readonly string[];
  images: readonly HowToImage[];
};

export type HowToPiece = { kind: "text"; text: string } | { kind: "label"; text: string };

const shot = HOW_TO_SHOT;

function image(name: string, alt: string, caption: string): HowToImage {
  return { src: `/how-to/${name}.webp`, alt, caption, width: shot.width, height: shot.height };
}

export const HOW_TO_TOPICS: readonly HowToTopic[] = [
  {
    id: "getting-started",
    title: "Getting started",
    steps: [
      "Open https://www.madacorns.com and type the email Dave invited.",
      "Tap **Email me a sign-in link**.",
      "Open that email and tap the link. It works once, and it expires in an hour.",
      "You land in your workspace. That is your own room: your handles, your posts, and your monthly budget. The rest of the family cannot see it.",
      "A handle is the account a post is for, such as a name on Instagram. You add those on **Handles**.",
      "If you are in more than one workspace, tap the name at the top. That opens **Which workspace?**. Tap the one you want.",
      "Your words and photos are sent to AI services to write captions and make or edit pictures. Only upload photos of people who are OK with that.",
    ],
    images: [
      image(
        "sign-in",
        "The sign-in page, with an email box and the button Email me a sign-in link.",
        "Sign in. There is no password.",
      ),
      image(
        "workspaces",
        "The Which workspace page, with two practice workspaces and this month's budget on each card.",
        "Pick a workspace when you have more than one.",
      ),
    ],
  },
  {
    id: "setting-up-a-handle",
    title: "Setting up a handle",
    steps: [
      "Tap **Handles**.",
      "Under **Add a handle**, pick the **Platform** and type the **Handle or page name**. Tap **Add handle**. MadAcorns never signs in to that account, and it never posts for you.",
      "Tap the words under **Default tone** that sound like you, such as **Funny**. New posts start with those words. You can change them on any single post.",
      "Under **Learn it from examples**, paste a few old posts, or tap **Add screenshots**. Then tap **Learn from these**. MadAcorns writes a short note about your style. You can edit that note.",
      "Open **More (optional): who it's for, words to avoid**. Under **Words to avoid**, type a word you do not want in captions, then tap **Add**.",
      "To put a mark on pictures, scroll to **Logos**. Type a **Logo name**, choose the file, and tap **Add logo**. On the handle, pick that logo under **Usual logo** and tap **Save logo choice**.",
    ],
    images: [
      image(
        "handles",
        "A practice handle, with Learn it from examples, Add screenshots, and Learn from these.",
        "Teach a handle your voice from old posts or screenshots.",
      ),
    ],
  },
  {
    id: "making-a-new-post",
    title: "Making a new post",
    steps: [
      "Tap **New post**. The page asks **What's on your mind?** Half a thought is fine. You can add a photo, a screenshot, or a link. Or add nothing.",
      "**Show me ideas** uses what you typed. **I've got nothing, inspire me** suggests ideas when you are stuck. **Start from my photo** uses a photo you already have and skips the questions.",
      "On an idea, tap **Use this**. **Remix** changes that one idea. **Save for later** keeps it. **Show different ideas** asks for a new set.",
      "A few short questions shape the post. Tap **Next**, or **Suggest for me** if you want a suggestion. **Skip to the brief** jumps ahead.",
      "**Check the brief** is the plan. Read it. Fix anything that looks wrong. The price is on that page.",
      "Tap **Make the post**. Nothing goes online yet.",
    ],
    images: [
      image(
        "new-post",
        "The New post page, asking What's on your mind, with Show me ideas, I've got nothing, inspire me, and Start from my photo.",
        "Three ways to start.",
      ),
      image(
        "ideas",
        "A list of practice ideas, each with a Use this button.",
        "Pick an idea, or ask for different ones.",
      ),
      image(
        "shape",
        "The first shaping question, Which accounts is this for, with a practice handle.",
        "Shape the post, or skip to the brief.",
      ),
      image(
        "photo-start",
        "Start from my photo, with a place to upload a photo, an optional note, and Make the post.",
        "Start from a photo you already have.",
      ),
    ],
  },
  {
    id: "the-picture",
    title: "The picture",
    steps: [
      "On the brief, **Make an AI picture** draws a new picture. **Use my photo** uses a photo you upload, or one you already added. Those saved photos are the reference photos.",
      "Only upload photos of people who are OK with that. When you choose **Keep likeness (people)** for a photo of a person, tick **I have this person's OK to use their photo**.",
      "On the draft, type a small change under **Change with my notes**, such as \"make the jar blue\", then tap the button. **Precise edit** is for a careful change. The button shows the most it can cost.",
      "If you edited your own photo, **Back to my original photo** puts the first photo back. That costs nothing.",
      "On a photo you uploaded, **Adjust photo** crops, turns, and brightens it. Choose a shape such as **Square 1:1**, tap **Rotate left** or **Rotate right**, and move **Brightness**. Tap **Save adjustments**. This is free.",
      "**Add text** puts words on the picture. Drag a line to move it. **Add another line** adds more. Tap **Save text**. This is free.",
      "**Move logo** slides the logo and changes its size. **Reset to corner** puts it back. Tap **Save placement**. This is free.",
      "If there is more than one picture, tap **Use this version** under the one you want. **Using this version** is the one on screen.",
    ],
    images: [
      image(
        "picture-choice",
        "The brief's picture choice, with Make an AI picture selected and Use my photo underneath.",
        "Choose a drawn picture or your own photo.",
      ),
      image(
        "draft",
        "The draft, with Change with my notes and Precise edit under the picture.",
        "Ask for a change. The button shows the price.",
      ),
      image(
        "adjust",
        "Adjust photo, with crop shapes, Rotate left, Rotate right, Brightness, and Save adjustments.",
        "Crop, turn, and brighten a photo you uploaded. This is free.",
      ),
    ],
  },
  {
    id: "captions",
    title: "Captions",
    steps: [
      "The caption is the words of the post. You can edit them yourself.",
      "The number under the box is the length of what gets posted. If the number turns red, it is too long for that platform.",
      "**Hashtags** sit under the caption. They are copied on their own.",
      "**Alt text** is one sentence for someone who cannot see the picture. You can edit it.",
      "**Redo caption** writes a new caption and leaves the picture. The button shows the price.",
      "If the caption and the picture no longer match, **Redo both** writes a new caption and a new picture that goes with it. On your own photo, **Redo both** only rewrites the caption. The photo stays.",
    ],
    images: [
      image(
        "caption",
        "The caption box, the character count under it, hashtags, and the alt text box.",
        "The number under the caption is the length that gets posted.",
      ),
    ],
  },
  {
    id: "posting-it",
    title: "Posting it",
    steps: [
      "Nothing is posted for you. The draft says **Nothing is posted.**",
      "On a phone, tap **Share** to send the picture and the words to another app.",
      "**Copy caption**, **Copy hashtags**, and **Copy alt text** put those words on your clipboard so you can paste them.",
      "For an X account, tap **Post on X**. For Threads, tap **Post on Threads**. You still attach the picture yourself.",
      "Read the line that starts with **How to post**. It is the short set of steps for that platform.",
      "On a computer, tap **Download picture**, then paste the caption into the app.",
    ],
    images: [
      image(
        "posting",
        "The posting buttons on a phone: Share, Copy caption, Copy hashtags, Copy alt text, and Post on X, plus the How to post line.",
        "Share on a phone. Download picture on a computer.",
      ),
    ],
  },
  {
    id: "costs",
    title: "Costs and the monthly cap",
    steps: [
      "Ideas, the brief, captions, and a new AI picture cost money. The price shows before you tap, under **Maximum cost**, as a line like **Up to $0.33 per version**.",
      "The top of the screen shows this month so far, like **$0.06 of $5.00**. Each workspace has its own amount.",
      "These are free: signing in, editing the brief by hand, cropping and brightening a photo, text on the picture, moving a logo, copying, sharing, and downloading.",
      "If a tap would go past the monthly budget, the page says **This would go over the monthly budget. Ask Dave to raise the cap.** That tap is not charged.",
    ],
    images: [
      image(
        "brief",
        "The brief's price, labeled Maximum cost, with Up to a dollar amount and the Make the post button.",
        "The price is on the brief before you make the post.",
      ),
      image(
        "spend",
        "The top bar of a practice workspace, showing dollars spent of this month's budget.",
        "The top bar is this month's budget.",
      ),
    ],
  },
  {
    id: "drafts-and-history",
    title: "Drafts and history",
    steps: [
      "If you left a post unfinished, **New post** can show **Continue your last draft**. Tap it to pick up where you stopped.",
      "Tap **History** to find old posts. Type in **Search posts**, or tap **Ready** or **Not finished**.",
      "Tap a post, then **Open in draft**, to see it again. **Back to history** returns to the list.",
    ],
    images: [
      image(
        "continue",
        "The New post page offering Continue your last draft.",
        "Pick up an unfinished post.",
      ),
      image(
        "history",
        "History, with a search box, Ready and Not finished filters, and one practice post.",
        "Old posts live in History.",
      ),
    ],
  },
  {
    id: "getting-help",
    title: "Getting help",
    steps: ["If you get stuck, ask Dave. The sign-in page says **Ask Dave** if you need access."],
    images: [],
  },
];

export function howToPieces(source: string): HowToPiece[] {
  const pieces: HowToPiece[] = [];
  const pattern = /\*\*([^*]+)\*\*/g;
  let last = 0;
  for (const match of source.matchAll(pattern)) {
    const index = match.index ?? 0;
    if (index > last) pieces.push({ kind: "text", text: source.slice(last, index) });
    pieces.push({ kind: "label", text: match[1] ?? "" });
    last = index + match[0].length;
  }
  if (last < source.length) pieces.push({ kind: "text", text: source.slice(last) });
  if (pieces.length === 0) pieces.push({ kind: "text", text: source });
  return pieces;
}

export function howToImageSrcs(): string[] {
  return HOW_TO_TOPICS.flatMap((topic) => topic.images.map((item) => item.src));
}
