"""Compute stage-by-stage item win rates, common next buys, and early vs. late matchups."""

from collections import defaultdict
from math import sqrt

from rating import MIN_GOOD_BUY_RATE, MIN_OUTCOME_PURCHASES, WIN_RATE_GAP, low_pick_and_win, win_bounds


# Game stages (0-9m, 9-20m, 20-30m, 30m+) matching Deadlock API's item-flow columns.
PHASES = (
    (0, 0, 540, 0),
    (1, 540, 1200, 540),
    (2, 1200, 1800, 1200),
    (3, 1800, None, 1800),
)
MIN_FLOW_NODE_MATCHES = 100
MIN_EDGE_MATCHES = 100
MIN_EDGE_SHARE = 80
MAX_EDGES_PER_ITEM = 5
MIN_DISJOINT_ADJUSTED_LIFT = 0.03
MIN_PHASE_GOOD_BUY_RATE = 15


def phase_query_params(window, bought_start_s, bought_end_s):
    """Build item-stats query bounds for a single purchase phase."""
    params = {**window, "min_bought_at_s": bought_start_s}
    if bought_end_s is not None:
        params["max_bought_at_s"] = bought_end_s
    return params


def summarize_flow(flow_payload, valid_items):
    """Collect stage win rates and common follow-up items from item-flow data."""
    if not isinstance(flow_payload, dict):
        return {}, {}, {}
    reached = flow_payload.get("reached_per_column") or []
    reached_wins = flow_payload.get("reached_wins_per_column") or []
    stage_baselines = {}
    for col, (total, wins) in enumerate(zip(reached, reached_wins)):
        if isinstance(total, int) and isinstance(wins, int) and total > 0 and 0 <= wins <= total:
            stage_baselines[col] = round(1000 * wins / total)

    item_phases = defaultdict(dict)
    item_good = set()
    node_totals = defaultdict(int)
    for node in flow_payload.get("nodes") or ():
        item_id = node.get("item_id")
        col = node.get("column")
        matches = node.get("matches", 0)
        if item_id not in valid_items or not isinstance(col, int) or col not in stage_baselines:
            continue
        if not isinstance(matches, int) or matches < MIN_FLOW_NODE_MATCHES:
            continue
        stage_pop = reached[col]
        stage_base = stage_baselines[col]
        adj_raw = node.get("adjusted_win_rate")
        adj_win = round(1000 * adj_raw) if isinstance(adj_raw, (int, float)) else round(1000 * node.get("wins", 0) / matches)
        adj_win = max(0, min(1000, adj_win))
        buy_share = min(1000, round(1000 * matches / stage_pop))
        avg_nw = round(node.get("avg_net_worth_at_buy") or 0)
        item_phases[item_id][str(col)] = [buy_share, adj_win, matches, stage_base, avg_nw]
        node_totals[item_id, col] = matches

        # Require enough games, regular buying at this stage, and at least 3% higher win rate than the stage average.
        bounds = win_bounds({"win": adj_win, "count": matches})
        if (buy_share >= MIN_GOOD_BUY_RATE and bounds is not None and
                adj_win >= stage_base + WIN_RATE_GAP and bounds[0] >= stage_base):
            item_good.add(item_id)

    edges_by_source = defaultdict(list)
    for edge in flow_payload.get("edges") or ():
        src = edge.get("from_item_id")
        dst = edge.get("to_item_id")
        col = edge.get("from_column")
        matches = edge.get("matches", 0)
        wins = edge.get("wins", 0)
        src_total = node_totals.get((src, col), 0)
        if src not in valid_items or dst not in valid_items or src == dst or src_total <= 0:
            continue
        if not isinstance(matches, int) or matches < MIN_EDGE_MATCHES:
            continue
        share = min(1000, round(1000 * matches / src_total))
        next_base = stage_baselines.get(col + 1)
        win_permille = round(1000 * wins / matches) if matches > 0 else 0
        if share < MIN_EDGE_SHARE or (next_base is not None and win_permille < next_base - 10):
            continue
        edges_by_source[src].append((share, win_permille, dst))

    edges = {}
    for src, candidates in edges_by_source.items():
        # When an item shows up in multiple stages, keep its strongest follow-up rate per next item.
        best_by_dst = {}
        for share, win_permille, dst in candidates:
            prev = best_by_dst.get(dst)
            if prev is None or (share, win_permille) > (prev[0], prev[1]):
                best_by_dst[dst] = (share, win_permille)
        ranked = sorted(((share, win_p, dst) for dst, (share, win_p) in best_by_dst.items()), reverse=True)
        edges[src] = [[dst, share] for share, _, dst in ranked[:MAX_EDGES_PER_ITEM]]

    return dict(item_phases), item_good, edges


def _disjoint_gap(total_count, total_wins, subset_count, subset_wins):
    """Compare win rate against one enemy versus all other matches without that enemy."""
    other_count = total_count - subset_count
    other_wins = total_wins - subset_wins
    if min(subset_count, other_count) < MIN_OUTCOME_PURCHASES or not 0 <= other_wins <= other_count:
        return None
    return subset_wins / subset_count - other_wins / other_count


def _z_margin(p1, n1, p2, n2):
    se = sqrt(p1 * (1 - p1) / n1 + p2 * (1 - p2) / n2)
    return 1.96 * se


def phase_matchup_outcomes(overall_rows, enemy_rows, hero_total, opponent_totals, valid_items,
                           min_good_buy=MIN_PHASE_GOOD_BUY_RATE):
    """Find matchups that win or lose noticeably more often at this stage than usual."""
    if not hero_total or not opponent_totals:
        return {}
    hero_matches = hero_total.get("matches", 0)
    hero_wins = hero_total.get("wins", 0)
    if not isinstance(hero_matches, int) or not isinstance(hero_wins, int) or hero_matches <= 0:
        return {}

    hero_gaps = {}
    hero_baselines = {}
    for enemy_id, row in opponent_totals.items():
        e_matches = row.get("matches_played", 0)
        e_wins = row.get("wins", 0)
        if not isinstance(e_matches, int) or not isinstance(e_wins, int) or e_matches <= 0:
            continue
        hero_baselines[enemy_id] = round(1000 * e_wins / e_matches)
        gap = _disjoint_gap(hero_matches, hero_wins, e_matches, e_wins)
        if gap is not None:
            hero_gaps[enemy_id] = gap

    overall_by_item = {}
    for row in overall_rows or ():
        item_id = row.get("item_id")
        if item_id in valid_items:
            overall_by_item[item_id] = row

    outcomes = defaultdict(dict)
    for row in enemy_rows or ():
        item_id = row.get("item_id")
        enemy_id = row.get("bucket")
        base_row = overall_by_item.get(item_id)
        if base_row is None or enemy_id not in hero_gaps:
            continue
        e_count = row.get("matches", 0)
        e_wins = row.get("wins", 0)
        t_count = base_row.get("matches", 0)
        t_wins = base_row.get("wins", 0)
        if not all(isinstance(v, int) for v in (e_count, e_wins, t_count, t_wins)):
            continue
        if e_count < MIN_OUTCOME_PURCHASES or e_count > opponent_totals[enemy_id]["matches_played"]:
            continue
        item_gap = _disjoint_gap(t_count, t_wins, e_count, e_wins)
        if item_gap is None:
            continue

        adjusted = item_gap - hero_gaps[enemy_id]
        other_count = t_count - e_count
        other_wins = t_wins - e_wins
        ci = _z_margin(e_wins / e_count, e_count, other_wins / other_count, other_count)
        win_permille = round(1000 * e_wins / e_count)
        buy_permille = round(1000 * e_count / opponent_totals[enemy_id]["matches_played"])
        baseline = hero_baselines[enemy_id]

        if buy_permille >= min_good_buy and adjusted >= MIN_DISJOINT_ADJUSTED_LIFT and (adjusted - ci) >= 0:
            outcomes[item_id][enemy_id] = ["good", win_permille, buy_permille, e_count]
            continue

        sample = {"win": win_permille, "buy": buy_permille, "count": e_count}
        bounds = win_bounds(sample)
        if low_pick_and_win(sample, baseline, bounds) and adjusted <= -MIN_DISJOINT_ADJUSTED_LIFT:
            outcomes[item_id][enemy_id] = ["low", win_permille, buy_permille, e_count]
        elif adjusted <= -MIN_DISJOINT_ADJUSTED_LIFT and (adjusted + ci) < 0 and bounds and bounds[1] < baseline:
            outcomes[item_id][enemy_id] = ["below", win_permille, buy_permille, e_count, baseline]

    return dict(outcomes)
