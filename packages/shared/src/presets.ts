export interface MoodPresetTrack {
  youtubeVideoId: string;
  title: string;
  channelName: string;
  durationSec: number;
}

export interface MoodPreset {
  id: string;
  name: string;
  emoji: string;
  description: string;
  tracks: MoodPresetTrack[];
}

export const MOOD_PRESETS: MoodPreset[] = [
  {
    id: "lofi-study",
    name: "Lo-Fi Study",
    emoji: "🎧",
    description: "Chill beats for focus & late-night coding",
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
  {
    id: "2000s-throwbacks",
    name: "2000s Throwbacks",
    emoji: "💿",
    description: "Nostalgic 2000s hits everyone knows",
    tracks: [
      {
        youtubeVideoId: "gGdGFtwCNBE",
        title: "The Killers - Mr. Brightside",
        channelName: "The Killers",
        durationSec: 227,
      },
      {
        youtubeVideoId: "PWgvGjAhvIw",
        title: "OutKast - Hey Ya!",
        channelName: "OutKast",
        durationSec: 302,
      },
      {
        youtubeVideoId: "kXYiU_JCYtU",
        title: "Linkin Park - Numb",
        channelName: "Linkin Park",
        durationSec: 187,
      },
      {
        youtubeVideoId: "C-u5WLJ9Yk4",
        title: "Britney Spears - ...Baby One More Time",
        channelName: "Britney Spears",
        durationSec: 237,
      },
    ],
  },
  {
    id: "house-party",
    name: "House Party",
    emoji: "🪩",
    description: "High-energy dance & crowd-pleasers",
    tracks: [
      {
        youtubeVideoId: "OPf0YbXqDm0",
        title: "Mark Ronson - Uptown Funk ft. Bruno Mars",
        channelName: "Mark Ronson",
        durationSec: 270,
      },
      {
        youtubeVideoId: "fRh_vgS2dFE",
        title: "Justin Bieber - Sorry",
        channelName: "Justin Bieber",
        durationSec: 205,
      },
      {
        youtubeVideoId: "ZbZSe6N_BXs",
        title: "Pharrell Williams - Happy",
        channelName: "Pharrell Williams",
        durationSec: 247,
      },
      {
        youtubeVideoId: "nfWlot6h_JM",
        title: "Taylor Swift - Shake It Off",
        channelName: "Taylor Swift",
        durationSec: 242,
      },
    ],
  },
  {
    id: "road-trip",
    name: "Road Trip Classics",
    emoji: "🚗",
    description: "Sing-along anthems for the open road",
    tracks: [
      {
        youtubeVideoId: "1w7OgIMMRc4",
        title: "Guns N' Roses - Sweet Child O' Mine",
        channelName: "Guns N' Roses",
        durationSec: 303,
      },
      {
        youtubeVideoId: "fJ9rUzIMcZQ",
        title: "Queen - Bohemian Rhapsody",
        channelName: "Queen Official",
        durationSec: 359,
      },
      {
        youtubeVideoId: "1k8craCGpgs",
        title: "Journey - Don't Stop Believin'",
        channelName: "Journey",
        durationSec: 251,
      },
      {
        youtubeVideoId: "IXdNnw99-Ic",
        title: "Pink Floyd - Wish You Were Here",
        channelName: "Pink Floyd",
        durationSec: 317,
      },
    ],
  },
];

export function getMoodPresetById(id: string | undefined): MoodPreset | undefined {
  if (!id) return undefined;
  return MOOD_PRESETS.find((p) => p.id === id);
}
