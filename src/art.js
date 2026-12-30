// The extension's own pictures, in place of real players and team logos: a
// head-and-shoulders outline for every player, and the sport's ball for every
// team. Data URIs, so nothing is loaded and no likeness or trademark is drawn.
(globalThis.SNP ||= {}).art = (() => {
  const svg = (body) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">${body}</svg>`)}`;
  const lines = (color, width, d) => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;

  // `portrait` is the same outline with a finer line, for the player cards' large picture.
  const outline = (width) => svg(lines('#8f9bb3', width, 'M32 8c-8 0-13 6-13 14s5 17 13 17 13-9 13-17S40 8 32 8zM25 37v7c-10 2-17 7-18 17M39 37v7c10 2 17 7 18 17'));
  const head = outline(3);
  const portrait = outline(1.1);

  const BALLS = {
    nba: `<circle cx="32" cy="32" r="29" fill="#e8823a"/>${lines('#3b2314', 3, 'M32 3v58M3 32h58M12 12c14 11 14 29 0 40M52 12c-14 11-14 29 0 40')}`,
    nfl: `<path d="M3 32C14 8 50 8 61 32 50 56 14 56 3 32z" fill="#9a5630"/>${lines('#fff', 3, 'M22 32h20M26 27v10M32 27v10M38 27v10')}`,
    clubsoccer: `<circle cx="32" cy="32" r="29" fill="#f2f4f8"/><path d="M32 21l11 8-4 13H25l-4-13z" fill="#1b2433"/>${lines('#1b2433', 3, 'M32 21V4M43 29l16-6M39 42l10 15M25 42L15 57M21 29L5 23')}`,
    mlb: `<circle cx="32" cy="32" r="29" fill="#f2f4f8"/>${lines('#c8393f', 3, 'M14 10c10 13 10 31 0 44M50 10c-10 13-10 31 0 44')}`,
    nhl: '<path d="M6 24v16c0 7 12 12 26 12s26-5 26-12V24z" fill="#1b2433"/><ellipse cx="32" cy="24" rx="26" ry="12" fill="#4a5870"/>',
  };
  const plain = '<circle cx="32" cy="32" r="29" fill="#8f9bb3"/>';
  const balls = new Map();

  // `sport` as Sleeper names it ('nba', 'clubsoccer:epl').
  function ball(sport) {
    const key = String(sport).split(':')[0];
    if (!balls.has(key)) balls.set(key, svg(BALLS[key] || plain));
    return balls.get(key);
  }

  return { head, portrait, ball };
})();
