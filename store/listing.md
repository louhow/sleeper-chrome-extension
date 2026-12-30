# Chrome Web Store: what to enter

Developer console: <https://chrome.google.com/webstore/devconsole>

## Account page (once)

- Turn on 2-Step Verification for the Google account first: <https://myaccount.google.com/signinoptions/twosv>.
- Set a publisher name, then add and verify a contact email.
- Declare trader or non-trader (a free hobby project is normally non-trader).

## Package

Click **Add new item** and upload `store/extension.zip` (rebuild with `npm run package`).
The name, short description and version come from the manifest.

## Store listing tab

**Description:**

```
Unofficial Tools for Sleeper fills in what the sleeper.com fantasy sports website leaves out. Not made, endorsed or supported by Sleeper.

NBA
• Team, Matchup and League tabs on the web, with weekly game strips and Lock-In
• Optimize lineup
• Waiver bids, free-agent adds, IR and taxi moves
• Player cards with game logs, news and depth chart

NFL
• Compact Team, Matchup and League tabs, and Optimize lineup
• Chopped league views: chopping block and graveyard
• Last 5 column on the Players tab

Premier League
• Match, Team, Players and League pages, lineup changes and waivers

Everywhere
• Trades written out in chat, more compact chat, paste images to send them
• Player cards with real-life draft and contract details

You need a Sleeper account and a fantasy league. Everything runs in your browser: no ads, no tracking, and the author never sees your data. Source code: https://github.com/louhow/sleeper-chrome-extension
```

| Field | Value |
| --- | --- |
| Category | Entertainment |
| Language | English (United States) |
| Store icon | `icons/icon-128.png` |
| Screenshots | the five files in `store/screenshots/`, in number order |
| Homepage URL | `https://github.com/louhow/sleeper-chrome-extension` |
| Support URL | `https://github.com/louhow/sleeper-chrome-extension/issues` |
| Mature content | off |

## Privacy tab

**Single purpose:**

```
Adds missing fantasy sports features to the sleeper.com website: team, matchup, league and player views and lineup and waiver tools.
```

**storage justification:**

```
Saves the user's settings, recent lineups (to know which games can still be locked), last viewed team and view, and cached player lookups, so they persist between visits and are not fetched repeatedly.
```

**Host permission justification:**

```
sleeper.com: the extension adds its views and tools to this site and reads and saves the user's own league data there.
site.web.api.espn.com and sports.core.api.espn.com: look up a professional athlete's draft and contract, shown on their player card. Only the athlete's name is used.
```

**Remote code:** No, I am not using remote code.

**Data usage, tick:**

- Authentication information (the Sleeper session token, sent only to Sleeper)
- Personal communications (league chat is read on the page to reformat it)
- Website content (league data and page content on sleeper.com)
- Personally identifiable information (league members' user names)

Leave the rest unticked, and tick all three Limited Use certifications.

**Privacy policy URL:** `https://github.com/louhow/sleeper-chrome-extension/blob/main/PRIVACY.md`

## Distribution tab

- Payments: free.
- Visibility: **Unlisted** if it is just for your league, **Public** to be searchable.
- Regions: all.

## Test instructions tab

```
The extension works on https://sleeper.com for a signed-in user with a fantasy league. Create a free account, join or create an NBA or NFL league, and open the league's Team, Matchup or League tab.
```

## Then

Click **Submit for review**.
To choose the release moment yourself, untick automatic publishing in the confirmation dialog; you then have 30 days to publish.
