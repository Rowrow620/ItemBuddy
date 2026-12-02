![ItemBuddy, a Deadlock shop mod](docs/itembuddy-banner.png)

[![Download](docs/download.png)](https://github.com/Rowrow620/ItemBuddy/releases)
[![Report a bug](docs/report-a-bug.png)](https://github.com/Rowrow620/ItemBuddy/issues)

ItemBuddy suggests up to three items in Deadlock’s shop based on your hero, the enemy team, and the match clock. Hover an item to see which enemies it’s good against or how it rates for your hero.

Recommendations use a bundled snapshot of public match stats and work offline. [Deadlock API](https://api.deadlock-api.com/docs)

## Install

Download `ItemBuddy.vpk` from Releases and close Deadlock. In Deadlock Mod Manager, choose **Add Local Mod** and enable ItemBuddy in your profile.

<details>
<summary>Manual install</summary>

1. In Steam, right-click Deadlock and choose **Manage → Browse local files**.
2. Create `game/citadel/addons/itembuddy`. Copy `ItemBuddy.vpk` into that folder and rename it to `pak01_dir.vpk`.
3. Back up `game/citadel/gameinfo.gi`, then open it in a text editor. Inside `SearchPaths`, add this line above the existing `Game citadel` entry.

   ```text
   Game    citadel/addons/itembuddy
   ```

4. Save the file and start Deadlock.

To uninstall, remove the line you added and the `itembuddy` folder. If a game update resets `gameinfo.gi`, add the line again.

</details>

Open the shop and click Rem beside Quick Buy.

## Build from source

Requires Python 3.12 or later and a local Deadlock install on Windows.

```powershell
python tools/stats.py
python tools/build.py
```

The package is written to `dist/ItemBuddy.vpk`.

## In the shop

<p>
  <img src="docs/screenshots/shortlist.png" alt="Pocket’s shortlist with item icons, prices, and six enemy portraits" width="395">
  <img src="docs/screenshots/item-counter.png" alt="Dispel Magic rated Counter beside its price, with an enemy portrait" width="395">
</p>

<details>
<summary>Shortlist and controls</summary>

![Pocket’s shortlist filtered by enemy, with Healing Rite rated Situational](docs/screenshots/shortlist-filter.png)

![The Info button shows common purchase windows below the picks](docs/screenshots/shortlist-info.png)

![Rem and the lock button beside Quick Buy](docs/screenshots/shop-controls.png)

</details>

<details>
<summary>More item ratings</summary>

![Mystic Burst rated Common beside its price](docs/screenshots/item-rating.png)

![Reactive Barrier rated Situational beside its price, with an enemy portrait](docs/screenshots/item-situational.png)

![Spirit Burn rated Generally good beside its price](docs/screenshots/item-generally-good.png)

![Restorative Locket rated Low pick / low win against the pictured enemy](docs/screenshots/item-low-pick-low-win.png)

</details>

## Item ratings

| Rating | What it means |
| --- | --- |
| **Counters** | Players on your hero who bought the item had strong win results against the pictured enemy. |
| **Generally good** | Strong results overall for your hero. |
| **Common** | Players buy it often on your hero. |
| **Situational** | A matchup-dependent pick or an item with mixed results. |
| **Rare** / **Rarely bought** | Players buy it infrequently or almost never on your hero. |
| **Low pick / low win** | Players buy it rarely and win less often with it. |
| **Underperforms** | Players on your hero who bought it won less often than usual against the pictured enemy. |
| **Not Enough Data** | There is too little matchup data for a win-rate comparison. |

A portrait shows which enemy the rating applies to. On a **Situational** rating, it means players buy the item more often against that enemy without losing more than usual.

### How ratings are found

ItemBuddy looks at how often players buy an item and how often they win with it on your hero. It compares results against specific enemies with your hero’s usual results and checks that enough matches support the rating. The shortlist and item tooltip both use **Counters** for qualifying results and show which enemies the rating applies to.

## License

ItemBuddy’s source code is licensed under the [MIT License](LICENSE).

Rem artwork and the game assets shown in screenshots are from Deadlock.
