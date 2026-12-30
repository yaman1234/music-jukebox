export interface MoodPresetTrack {
  youtubeVideoId: string;
  title: string;
  channelName: string;
  durationSec: number;
}

export interface AutoDjPresetProfile {
  language: string;
  genre: string;
  artists: string;
}

export interface MoodPreset {
  id: string;
  name: string;
  emoji: string;
  description: string;
  autoDj: AutoDjPresetProfile;
  tracks: MoodPresetTrack[];
}

export interface AutoDjMoodChip {
  id: string;
  label: string;
  autoDj: AutoDjPresetProfile;
}

export const AUTO_DJ_LANGUAGES = [
  "Nepali",
  "Hindi",
  "English",
  "Punjabi",
  "Korean",
  "Spanish",
] as const;

export const AUTO_DJ_GENRES = [
  "Pop",
  "Lo-Fi",
  "Rock",
  "Acoustic",
  "Indie",
  "Hip-Hop",
  "EDM",
  "Jazz",
  "Folk",
] as const;

export const MOOD_PRESETS: MoodPreset[] = [
  {
    id: "cafe-acoustic",
    name: "Café Acoustic",
    emoji: "☕",
    description: "Warm acoustic & indie tracks for coffee shops",
    autoDj: {
      language: "English",
      genre: "Acoustic, Indie",
      artists: "Ed Sheeran, Vance Joy, Jason Mraz, Coldplay",
    },
    tracks: [
      {
        youtubeVideoId: "nSDgHBxUbVQ",
        title: "Ed Sheeran - Photograph",
        channelName: "Ed Sheeran",
        durationSec: 274,
      },
      {
        youtubeVideoId: "uJ_1HMAGb4k",
        title: "Vance Joy - Riptide",
        channelName: "Vance Joy",
        durationSec: 204,
      },
      {
        youtubeVideoId: "EkHTsc9PU2A",
        title: "Jason Mraz - I'm Yours",
        channelName: "Jason Mraz",
        durationSec: 242,
      },
      {
        youtubeVideoId: "yKNxeF4KMsY",
        title: "Coldplay - Yellow",
        channelName: "Coldplay",
        durationSec: 272,
      },
    ],
  },
  {
    id: "bollywood-chill",
    name: "Bollywood Chill",
    emoji: "🎬",
    description: "Soulful Hindi melodies & unplugged favourites",
    autoDj: {
      language: "Hindi",
      genre: "Acoustic, Pop",
      artists: "Arijit Singh, Pritam, A.R. Rahman, Mohit Chauhan",
    },
    tracks: [
      {
        youtubeVideoId: "BddP6PYo2gs",
        title: "Kesariya - Arijit Singh & Pritam",
        channelName: "Sony Music India",
        durationSec: 268,
      },
      {
        youtubeVideoId: "284Ov7ysmfA",
        title: "Channa Mereya - Arijit Singh",
        channelName: "Sony Music India",
        durationSec: 289,
      },
      {
        youtubeVideoId: "jHNNMj5bNQw",
        title: "Kabira - Yeh Jawaani Hai Deewani",
        channelName: "T-Series",
        durationSec: 224,
      },
      {
        youtubeVideoId: "T94PHkuydcw",
        title: "Kun Faya Kun - A.R. Rahman, Javed Ali, Mohit Chauhan",
        channelName: "T-Series",
        durationSec: 472,
      },
    ],
  },
  {
    id: "90s-rock",
    name: "90s Rock",
    emoji: "🎸",
    description: "Iconic 90s alternative & rock anthems",
    autoDj: {
      language: "English",
      genre: "Rock",
      artists: "Nirvana, Oasis, Radiohead, Metallica",
    },
    tracks: [
      {
        youtubeVideoId: "hTWKbfoikeg",
        title: "Nirvana - Smells Like Teen Spirit",
        channelName: "Nirvana",
        durationSec: 278,
      },
      {
        youtubeVideoId: "6hzrDeceEKc",
        title: "Oasis - Wonderwall",
        channelName: "Oasis",
        durationSec: 259,
      },
      {
        youtubeVideoId: "XFkzRNyygfk",
        title: "Radiohead - Creep",
        channelName: "Radiohead",
        durationSec: 236,
      },
      {
        youtubeVideoId: "tAGnKpE4NCI",
        title: "Metallica - Nothing Else Matters",
        channelName: "Metallica",
        durationSec: 386,
      },
    ],
  },
  {
    id: "nepali-vibes",
    name: "Nepali Vibes",
    emoji: "🏔️",
    description: "Beloved Nepali indie, acoustic & folk classics",
    autoDj: {
      language: "Nepali",
      genre: "Acoustic, Indie, Folk",
      artists: "Sajjan Raj Vaidya, Bipul Chettri, Swoopna Suman, Sabin Rai",
    },
    tracks: [
      {
        youtubeVideoId: "GrlAInfP990",
        title: "Sajjan Raj Vaidya - Chitthi Bhitra",
        channelName: "Sajjan Raj Vaidya",
        durationSec: 290,
      },
      {
        youtubeVideoId: "0bfk90rWV9U",
        title: "Bipul Chettri - Syndicate",
        channelName: "Bipul Chettri",
        durationSec: 252,
      },
      {
        youtubeVideoId: "7SaM24Cjzj0",
        title: "Swoopna Suman - Kasari Bhanu",
        channelName: "Swoopna Suman",
        durationSec: 263,
      },
      {
        youtubeVideoId: "Ogr6ygCwRwc",
        title: "Sajjan Raj Vaidya - Hataarindai, Bataasindai",
        channelName: "Sajjan Raj Vaidya",
        durationSec: 306,
      },
    ],
  },
  {
    id: "hip-hop",
    name: "Hip-Hop",
    emoji: "🎤",
    description: "Hard-hitting rap classics & modern bangers",
    autoDj: {
      language: "English",
      genre: "Hip-Hop",
      artists: "Eminem, Kendrick Lamar, Drake, Post Malone",
    },
    tracks: [
      {
        youtubeVideoId: "_Yhyp-_hX2s",
        title: "Eminem - Lose Yourself",
        channelName: "Eminem",
        durationSec: 326,
      },
      {
        youtubeVideoId: "tvTRZJ-4EyI",
        title: "Kendrick Lamar - HUMBLE.",
        channelName: "Kendrick Lamar",
        durationSec: 184,
      },
      {
        youtubeVideoId: "xpVfcZ0ZcFM",
        title: "Drake - God's Plan",
        channelName: "Drake",
        durationSec: 356,
      },
      {
        youtubeVideoId: "ApXoWvfEYVU",
        title: "Post Malone, Swae Lee - Sunflower",
        channelName: "Post Malone",
        durationSec: 162,
      },
    ],
  },
  {
    id: "lofi-study",
    name: "Lo-Fi Study",
    emoji: "🎧",
    description: "Chill beats for focus & late-night sessions",
    autoDj: {
      language: "",
      genre: "Lo-Fi",
      artists: "Lofi Girl, ChilledCow",
    },
    tracks: [
      {
        youtubeVideoId: "lTRiuFIWV54",
        title: "1 A.M Study Session [lofi hip hop/chill beats]",
        channelName: "Lofi Girl",
        durationSec: 3600,
      },
      {
        youtubeVideoId: "wAPCSnD4L6w",
        title: "2 A.M Study Session [lofi hip hop/chill beats]",
        channelName: "Lofi Girl",
        durationSec: 3600,
      },
      {
        youtubeVideoId: "n61ULEU7CO0",
        title: "Best of lofi hip hop 2021 - beats to relax/study to",
        channelName: "Lofi Girl",
        durationSec: 3600,
      },
    ],
  },
];

export const AUTO_DJ_MOOD_CHIPS: AutoDjMoodChip[] = MOOD_PRESETS.map((p) => ({
  id: p.id,
  label: `${p.emoji} ${p.name}`,
  autoDj: p.autoDj,
}));

export function getMoodPresetById(id: string | undefined): MoodPreset | undefined {
  if (!id) return undefined;
  return MOOD_PRESETS.find((p) => p.id === id);
}
