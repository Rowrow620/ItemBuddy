"""Convert historical purchases into descriptive, sample-aware ratings."""

from math import sqrt

MIN_PURCHASES = 100
MIN_OUTCOME_PURCHASES = 250
# Rates use tenths of a percentage point.
COMMON_PURCHASE_RATE = 120
LOW_PURCHASE_RATE = 50
MIN_GOOD_BUY_RATE = 30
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


def matchup_signal(matchup, usual, hero_vs_enemy=None, hero_win=None):
    if matchup is None or usual is None:
        return None
    # Higher purchase share signals a matchup-specific choice. Both shares use
    # the total number of games in the buyer's corresponding cohort.
    increase = matchup["buy"] - usual["buy"]
    # Purchase enrichment is used for shortlist ranking.
    if matchup["count"] < 200 or increase < 4 or matchup["buy"] < 1.10 * usual["buy"]:
        return None
    if hero_vs_enemy is not None and "win" in matchup and "win" in usual:
        expected = hero_vs_enemy + usual["win"] - hero_win if hero_win is not None else hero_vs_enemy
        # Ignore extra purchases against an enemy when the item wins less than both baseline and expected.
        if matchup["win"] < min(hero_vs_enemy, expected):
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
            sample["buy"] >= MIN_GOOD_BUY_RATE and
            sample["win"] >= hero_win + WIN_RATE_GAP and bounds[0] >= hero_win):
        return "good"
    return "low" if low_pick_and_win(sample, hero_win, bounds) else None


def phase_adjusted_low(phases, usual):
    """Catch low-pick, low-win items even when raw win rates are skewed by late-game buyers."""
    if not phases or not usual or usual.get("buy", LOW_PURCHASE_RATE) >= LOW_PURCHASE_RATE:
        return False
    total = sum(node[2] for node in phases.values())
    if total < MIN_OUTCOME_PURCHASES:
        return False
    adj_win = round(sum(node[2] * node[1] for node in phases.values()) / total)
    stage_base = round(sum(node[2] * node[3] for node in phases.values()) / total)
    sample = {"buy": usual["buy"], "count": total, "win": adj_win}
    return low_pick_and_win(sample, stage_base, win_bounds(sample))


def _eligible_good_sample(sample, usual, hero_win):
    usual_buy = usual.get("buy", MIN_GOOD_BUY_RATE)
    if max(sample.get("buy", 0), usual_buy) < MIN_GOOD_BUY_RATE:
        return False
    if "count" in usual and "buy" in usual:
        usual_bounds = win_bounds(usual)
        if low_pick_and_win(usual, hero_win, usual_bounds):
            return False
    return True


def matchup_outcome(sample, hero_vs_enemy, usual, hero_win):
    """Flag strong historical matchups while accounting for the buyer's baseline."""
    bounds = win_bounds(sample)
    if bounds is None or hero_vs_enemy is None:
        return None
    if hero_win is not None and "win" in usual and _eligible_good_sample(sample, usual, hero_win):
        expected = hero_vs_enemy + usual["win"] - hero_win
        # Judge a matchup against both the opponent baseline and the item's
        # usual win lift so generic late-game items do not pass on margin noise.
        if (sample["win"] >= max(hero_vs_enemy, expected) + WIN_RATE_GAP and
                bounds[0] >= max(hero_vs_enemy, expected)):
            return "good"
    return "low" if low_pick_and_win(sample, hero_vs_enemy, bounds) else None


def underperforms_outcome(sample, hero_vs_enemy, usual, hero_win):
    """Flag matchups with a clear, reliable win-rate drop below baseline."""
    bounds = win_bounds(sample)
    if bounds is None or hero_vs_enemy is None or hero_win is None or not usual or "win" not in usual:
        return None
    expected = hero_vs_enemy + usual["win"] - hero_win
    reference = min(hero_vs_enemy, expected)
    if sample["win"] <= reference - WIN_RATE_GAP and bounds[1] < reference:
        return "below"
    return None
