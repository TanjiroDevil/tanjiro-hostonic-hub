const axios = require("axios");
const https = require("https");

const LRCLIB_SEARCH = "https://lrclib.net/api/search";
const LRCLIB_GET = "https://lrclib.net/api/get";
const ITUNES_SEARCH = "https://itunes.apple.com/search";

class LyricsScraper {
  constructor() {
    this.headers = {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
      Accept: "application/json",
      "lrclib-client": "LRCLIB-Web-Client",
    };
    this.agent = new https.Agent({ rejectUnauthorized: false });
  }
  clean(raw) {
    if (!raw) return null;
    return String(raw)
      .replace(/\[?\d{1,2}:\d{2}(?:[:.]\d{1,3})?\]?/g, "")
      .replace(/<\/?[^>]+(>|$)/g, "")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&nbsp;/g, " ")
      .replace(/\r/g, "")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }
  // Lowercase, drop diacritics, bracketed extras and release noise so
  // "Perfect (Remastered 2011) [Official Video]" compares equal to "perfect".
  normalize(value) {
    return String(value || "")
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/\([^)]*\)|\[[^\]]*\]/g, " ")
      .replace(/\b(feat|ft|featuring|remaster|remastered|version|official|video|lyrics|audio|live)\b/g, " ")
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim();
  }
  tokens(value) {
    const normalized = this.normalize(value);
    return normalized ? normalized.split(" ") : [];
  }
  similarity(a, b) {
    const left = this.tokens(a);
    const right = this.tokens(b);
    if (!left.length || !right.length) return 0;
    const one = this.normalize(a);
    const two = this.normalize(b);
    if (one === two) return 1;
    if (one.includes(two) || two.includes(one)) return 0.9;
    const setA = new Set(left);
    const setB = new Set(right);
    let shared = 0;
    for (const token of setA) if (setB.has(token)) shared += 1;
    return (shared / Math.max(setA.size, setB.size)) * 0.85;
  }
  async lrclibSearch(params) {
    try {
      const r = await axios.get(LRCLIB_SEARCH, {
        params,
        headers: this.headers,
        timeout: 15000,
        httpsAgent: this.agent,
      });
      return Array.isArray(r.data) ? r.data : [];
    } catch {
      return [];
    }
  }
  // Exact-record lookup: lrclib only answers when title and artist both match.
  async lrclibGet(trackName, artistName) {
    try {
      const r = await axios.get(LRCLIB_GET, {
        params: { track_name: trackName, artist_name: artistName },
        headers: this.headers,
        timeout: 15000,
        httpsAgent: this.agent,
      });
      const hit = r.data;
      if (!hit || hit.instrumental) return null;
      return hit.plainLyrics || hit.syncedLyrics ? hit : null;
    } catch {
      return null;
    }
  }
  // lrclib has no popularity ranking, so a bare title can surface a cover or an
  // obscure record. iTunes is popularity ranked, so use it to name the artist
  // that most people mean by this title, then fetch that exact record.
  async guessArtist(query) {
    try {
      const r = await axios.get(ITUNES_SEARCH, {
        params: { media: "music", entity: "song", limit: 5, term: query },
        headers: { "User-Agent": this.headers["User-Agent"], Accept: "application/json" },
        timeout: 15000,
      });
      const results = Array.isArray(r.data && r.data.results) ? r.data.results : [];
      for (const item of results) {
        if (!item || !item.artistName) continue;
        if (this.similarity(query, item.trackName) >= 0.75) {
          return { artist: item.artistName, title: item.trackName };
        }
      }
    } catch {
      return null;
    }
    return null;
  }
  // Score every hit against the request and keep the best one instead of
  // trusting lrclib's order. A hit is only usable when its title really
  // matches, and when an artist is known, when the artist matches too.
  pick(hits, query, artist) {
    let best = null;
    for (const hit of hits) {
      if (!hit || hit.instrumental) continue;
      if (!hit.plainLyrics && !hit.syncedLyrics) continue;
      const titleScore = this.similarity(query, hit.trackName);
      if (titleScore < 0.7) continue;
      let artistScore = null;
      let total = titleScore;
      if (artist) {
        artistScore = this.similarity(artist, hit.artistName);
        if (artistScore < 0.5) continue;
        total = titleScore * 0.6 + artistScore * 0.4;
      }
      if (total < 0.7) continue;
      if (!best || total > best.total) best = { hit, titleScore, artistScore, total };
    }
    return best;
  }
  toResult(hit, score) {
    const cleaned = this.clean(hit.plainLyrics || hit.syncedLyrics);
    if (!cleaned) return null;
    return {
      status: true,
      title: hit.trackName,
      artist: hit.artistName,
      album: hit.albumName || null,
      lyrics: cleaned,
      thumbnail: hit.albumArtUrl || null,
      matchScore: Number(score.toFixed(2)),
    };
  }
  // Returns a result object, or null when nothing matches well enough.
  async fetch(query, artist) {
    const givenArtist = artist || "";
    let resolvedArtist = givenArtist;
    let canonicalTitle = query;

    if (!resolvedArtist) {
      const guess = await this.guessArtist(query);
      if (guess) {
        resolvedArtist = guess.artist;
        canonicalTitle = guess.title;
      }
    }

    if (resolvedArtist) {
      const exact =
        (await this.lrclibGet(query, resolvedArtist)) ||
        (this.normalize(canonicalTitle) !== this.normalize(query)
          ? await this.lrclibGet(canonicalTitle, resolvedArtist)
          : null);
      if (exact) {
        const result = this.toResult(exact, 1);
        if (result) return result;
      }
    }

    const term = resolvedArtist ? `${query} ${resolvedArtist}` : query;
    const hits = await this.lrclibSearch({ q: term });
    const best = this.pick(hits, query, resolvedArtist);
    if (best) {
      const result = this.toResult(best.hit, best.total);
      if (result) return result;
    }

    // Only when the artist was guessed (not supplied by the caller) is it fair
    // to ignore it and try the bare title once more.
    if (resolvedArtist && resolvedArtist !== givenArtist) {
      const plainHits = await this.lrclibSearch({ q: query });
      const plainBest = this.pick(plainHits, query, null);
      if (plainBest) {
        const result = this.toResult(plainBest.hit, plainBest.total);
        if (result) return result;
      }
    }

    return null;
  }
}

module.exports = {
  name: 'lyrics',
  category: 'search',
  path: '/api/search/lyrics',
  description:
    "Search song lyrics on LRCLIB, matching the title and artist and picking the best result instead of the first one.",
  method: "GET",
  parameters: [
    { name: "q", required: true, description: "Song name (adding the artist helps)." },
    { name: "artist", required: false, description: "Artist name for a more accurate match." },
  ],
  handler: async (req, res) => {
    const q = req.query || {};
    const query = String(q.q || q.query || "").trim();
    const artist = String(q.artist || "").trim();
    if (!query) {
      return res.status(200).json({
        status: "active",
        usage: "/api/search/lyrics?q=Perfect&artist=Ed%20Sheeran",
      });
    }
    try {
      const data = await new LyricsScraper().fetch(query, artist);
      if (!data) {
        return res.status(200).json({
          status: false,
          error: "LYRICS_NOT_FOUND",
          message: `No lyrics matched "${query}"${artist ? ` by ${artist}` : ""}. Try adding the artist name.`,
        });
      }
      return res.status(200).json({ results: data });
    } catch (e) {
      return res.status(502).json({ status: false, error: "SCRAPER_ERROR", message: e.message });
    }
  },
};
