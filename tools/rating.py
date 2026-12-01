"""Convert historical purchases into descriptive, sample-aware ratings."""

from math import sqrt

MIN_PURCHASES = 100
MIN_OUTCOME_PURCHASES = 250
# Rates use tenths of a percentage point.
COMMON_PURCHASE_RATE = 120
LOW_PURCHASE_RATE = 50
LOW_WIN_RATE = 450
WIN_RATE_GAP = 30


def purchase_tuple(row):
    return row["matches"], row["avg_buy_time_s"]


def win_rate(row, count_key):
    wins, count = row.get("wins"), row[count_key]
    return round(1000 * wins / count) if count > 0 and isinstance(wins, int) and 0 <= wins <= count else None


def measure(purchases, population, wins=None):
    """Describe when and how often this cohort bought an item."""
    count, buy_time = purchases
    if count < MIN_PURCHASES or not 0 < count <= population:
        return None
    result = {
        "buy": round(1000 * count / population),
        "count": count,
        "minute": round(buy_time / 60),
    }
    if isinstance(wins, int) and 0 <= wins <= count:
        result["win"] = round(1000 * wins / count)
    return result


def overall_rating(stats):
    if stats is None:
        return None
    if stats["buy"] >= COMMON_PURCHASE_RATE:
        return "Common"
    if stats["buy"] < 30:
        return "Rare"
    return "Situational"


def matchup_signal(matchup, usual):
    if matchup is None or usual is None:
        return None
    # Higher purchase share signals a matchup-specific choice. Both shares use
    # the total number of games in the buyer's corresponding cohort.
    increase = matchup["buy"] - usual["buy"]
    # Purchase enrichment is used for shortlist ranking.
    if matchup["count"] < 200 or increase < 4 or matchup["buy"] < 1.10 * usual["buy"]:
        return None
    return {**matchup, "score": min(increase, 75)}


def win_bounds(sample):
    if sample is None or sample["count"] < MIN_OUTCOME_PURCHASES or "win" not in sample:
        return None
    rate = sample["win"] / 1000
    n = sample["count"]
    # Wilson bounds keep small or extreme samples from dominating the labels.
    z = 1.96
    denominator = 1 + z * z / n
    center = (rate + z * z / (2 * n)) / denominator
    margin = z * sqrt((rate * (1 - rate) + z * z / (4 * n)) / n) / denominator
    return (center - margin) * 1000, (center + margin) * 1000


def low_pick_and_win(sample, hero_win, bounds):
    return (bounds is not None and hero_win is not None and
            sample["buy"] < LOW_PURCHASE_RATE and sample["win"] < LOW_WIN_RATE and
            sample["win"] <= hero_win - WIN_RATE_GAP and bounds[1] < hero_win)


def overall_outcome(sample, hero_win):
    bounds = win_bounds(sample)
    if (bounds is not None and hero_win is not None and
            sample["win"] >= hero_win + WIN_RATE_GAP and bounds[0] >= hero_win):
        return "good"
    return "low" if low_pick_and_win(sample, hero_win, bounds) else None


def matchup_outcome(sample, hero_vs_enemy, usual, hero_win):
    """Flag strong historical matchups while accounting for the buyer's baseline."""
    bounds = win_bounds(sample)
    if bounds is None or hero_vs_enemy is None:
        return None
    if hero_win is not None and "win" in usual:
        expected = hero_vs_enemy + usual["win"] - hero_win
        # Judge a matchup against the hero's results for that opponent.
        # The item's usual win lift also has to clear the noise bound.
        if (sample["win"] >= hero_vs_enemy + WIN_RATE_GAP and
                bounds[0] >= max(hero_vs_enemy, expected)):
            return "good"
    return "low" if low_pick_and_win(sample, hero_vs_enemy, bounds) else None
