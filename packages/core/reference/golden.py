"""Dump golden test cases from the reference algorithm (bet.py, PLAN Appendix A).

Usage (from anywhere):  python packages/core/reference/golden.py
Writes packages/core/test/golden.json. Standard library only; deterministic (fixed seed).

bet.py is kept byte-for-byte as in PLAN Appendix A. The few §4 quantities it does not
return (W_min from §4.5, the §4.7 cash-out / hold values) are computed here with the same
conventions, and are marked as such in the JSON.
"""
import json
import math
import os
import random
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.dont_write_bytecode = True  # keep reference/ free of __pycache__
sys.path.insert(0, HERE)
import bet as B  # noqa: E402

OUT = os.path.join(HERE, "..", "test", "golden.json")
SEED = 20261206

DEFAULTS = dict(lot=0.01, tick=0.01, m=0.02, Lmax=25, sig=0.046, phi=0.0003, phi7max=0.00083)
MARKETS = {
    # §4.1, live 2026-12-06: tick, lot, maintenance per $ notional, tier-1 max leverage
    "SOL": dict(lot=0.01, tick=0.01, m=0.02, Lmax=25, p0=(20.0, 300.0)),
    "ETH": dict(lot=0.001, tick=0.1, m=0.02, Lmax=25, p0=(800.0, 5000.0)),
    "BTC": dict(lot=0.0001, tick=1.0, m=0.0125, Lmax=40, p0=(20000.0, 150000.0)),
}


TICK_EPS = 1e-9  # same float-noise slack as packages/core/src/snap.ts floorTicks/ceilTicks


def r_win_min(inp, out):
    """§4.5 W_min: W with the TP executed at its limit price as sent in §4.6, i.e. the tick-snapped
    floor(U·0.995/tick)·tick long / ceil(L·1.005/tick)·tick short (up to one tick worse than the raw
    band price, so the "at least" amount is never overstated)."""
    C, U, L, P0 = inp["C"], inp["U"], inp["L"], inp["P0"]
    tick = inp["tick"]
    q = out["lots"] * inp["lot"]
    N0 = q * P0
    phi = inp["phi"]
    if inp["direction"] == "up":
        x = math.floor(U * (1 - B.TP_BAND) / tick + TICK_EPS) * tick
        W = q * (x - P0) - B.F * N0 - B.F * q * x - phi * N0 * out["eup"]
    else:
        x = math.ceil(L * (1 + B.TP_BAND) / tick - TICK_EPS) * tick
        W = q * (P0 - x) - B.F * N0 - B.F * q * x + phi * N0 * out["edn"]
    return C + W


def case(name, P0, U, L, C, direction="up", **kw):
    inp = dict(DEFAULTS)
    inp.update(kw)
    inp.update(P0=P0, U=U, L=L, C=C, direction=direction)
    out = B.bet(P0, U, L, C, direction, lot=inp["lot"], tick=inp["tick"], m=inp["m"],
                Lmax=inp["Lmax"], sig=inp["sig"], phi=inp["phi"], phi7max=inp["phi7max"])
    out["R_win_min"] = r_win_min(inp, out)
    return dict(name=name, input=inp, output=out)


def cashout_rows(base, marks, exit_slip=B.S_TP):
    """§4.7 at t0 for example A: filled at P0, no funding accrued, exit VWAP = mark ∓ 2 bps.

    V    = collateral − unsettled funding + sign·q·(VWAP − P_fill) − f·q·VWAP
    Hold = P_live·R_win,rem + (1−P_live)·R_lose,rem, with remaining expected funding from the
           current mark (hitting times at the mark) on the entry notional q·P_fill.
    """
    inp, out = base["input"], base["output"]
    P0, U, L, C, sig, phi = inp["P0"], inp["U"], inp["L"], inp["C"], inp["sig"], inp["phi"]
    up = inp["direction"] == "up"
    q = out["lots"] * inp["lot"]
    Pf = P0
    N0 = q * Pf
    coll = C - B.F * N0
    rows = []
    for M in marks:
        P = (M - L) / (U - L) if up else (U - M) / (U - L)
        vw = M * (1 - exit_slip) if up else M * (1 + exit_slip)
        sign = 1 if up else -1
        V = coll + sign * q * (vw - Pf) - B.F * q * vw
        h = B.hit_dist(M, U, L, sig)
        if up:
            xu = U * (1 - B.S_TP); xl = L * (1 - B.S_SL)
            W = q * (xu - Pf) - B.F * N0 - B.F * q * xu - phi * N0 * h["eup"]
            Lo = min(C, q * (Pf - xl) + B.F * N0 + B.F * q * xl + phi * N0 * h["edn"])
        else:
            xl = L * (1 + B.S_TP); xu = U * (1 + B.S_SL)
            W = q * (Pf - xl) - B.F * N0 - B.F * q * xl + phi * N0 * h["edn"]
            Lo = min(C, q * (xu - Pf) + B.F * N0 + B.F * q * xu - phi * N0 * h["eup"])
        hold = P * (C + W) + (1 - P) * (C - Lo)
        rows.append(dict(mark=M, P=P, V=V, hold=hold, R_win_rem=C + W, R_lose_rem=C - Lo))
    return rows


def random_cases(n, rng):
    cases = []
    tries = 0
    while len(cases) < n:
        tries += 1
        sym = rng.choice(list(MARKETS))
        mk = MARKETS[sym]
        tick = mk["tick"]
        P0 = round(rng.uniform(*mk["p0"]) / tick) * tick
        a = rng.uniform(0.005, 0.5)
        b = rng.uniform(0.005, 0.5)
        U = round(P0 * (1 + a) / tick) * tick
        L = round(P0 * (1 - b) / tick) * tick
        if not (L < P0 < U):
            continue
        if (U - P0) / P0 < 0.005 or (P0 - L) / P0 < 0.005:
            continue
        C = round(rng.uniform(5, 100), 2)
        kw = dict(lot=mk["lot"], tick=tick, m=mk["m"], Lmax=mk["Lmax"],
                  sig=round(rng.uniform(0.02, 0.08), 4),
                  phi=round(rng.uniform(-0.001, 0.001), 6),
                  phi7max=round(rng.uniform(0.0, 0.002), 6))
        direction = rng.choice(["up", "down"])
        try:
            c = case(f"rand-{len(cases):03d}-{sym}", P0, U, L, C, direction, **kw)
        except ZeroDivisionError:
            continue  # bet.py divides by q: lots == 0 (stake too small for the range) is invalid
        o = c["output"]
        # "valid": lot rule (§4.3.7) and max duration (§4.3.5) hold
        if o["lots"] < 20 or o["q90"] > 30:
            continue
        c["input"]["symbol"] = sym
        cases.append(c)
    return cases, tries


def main():
    rng = random.Random(SEED)
    A = case("A", 62.03, 70.0, 58.0, 10.0, "up")
    Bc = case("B", 62.03, 70.0, 58.0, 10.0, "down")
    Cc = case("C", 73.0, 85.0, 67.0, 10.0, "up")
    P0 = 62.03
    presets = [case(f"preset-{nm}", P0, P0 * (1 + u), P0 * (1 - l), 10.0, "up")
               for nm, u, l in [("coin-flip", .05, .05), ("1-in-3", .10, .05),
                                ("1-in-4", .15, .05), ("safer", .05, .10), ("quick", .04, .04)]]
    symmetric = [case(f"sym-{round(x * 100)}pct", P0, P0 * (1 + x), P0 * (1 - x), 10.0, "up")
                 for x in (0.01, 0.02, 0.03, 0.04, 0.05, 0.08, 0.10)]
    rand, tries = random_cases(200, rng)
    doc = dict(
        meta=dict(source="packages/core/reference/bet.py (PLAN Appendix A)", generator="golden.py",
                  seed=SEED, random_tries=tries,
                  constants=dict(TAKER=B.TAKER, BUILDER=B.BUILDER, F=B.F, DELTA=B.DELTA, EPS=B.EPS,
                                 S_TP=B.S_TP, S_SL=B.S_SL, PHI_FLOOR=B.PHI_FLOOR,
                                 SL_BAND=B.SL_BAND, TP_BAND=B.TP_BAND),
                  notes="R_win_min and cashout rows are computed in golden.py (§4.5, §4.7), not bet.py."),
        examples=[A, Bc, Cc],
        cashout=dict(base="A", rows=cashout_rows(A, [59.0, 60.0, 62.03, 66.0, 69.5])),
        presets=presets,
        symmetric=symmetric,
        random=rand,
    )
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8", newline="\n") as fh:
        json.dump(doc, fh, indent=1, allow_nan=False)
        fh.write("\n")
    print(f"wrote {os.path.normpath(OUT)}: 3 examples, 5 cash-out rows, {len(presets)} presets, "
          f"{len(symmetric)} symmetric, {len(rand)} random (from {tries} tries)")
    for c in (A, Bc, Cc):
        o = c["output"]
        print(f"{c['name']}: lots {o['lots']} N {o['N']:.2f} liq0 {o['liq0']:.2f} liqH {o['liqH']:.2f} "
              f"SL {o['sl_exec']:.2f} R_win {o['R_win']:.2f} (min {o['R_win_min']:.2f}) "
              f"R_lose {o['R_lose']:.2f} cost {o['cost']:.2f} rev {o['rev']:.3f} ok {o['ok']}")
    for r in doc["cashout"]["rows"]:
        print(f"cashout {r['mark']:.2f}: P {r['P'] * 100:.1f}% V {r['V']:.2f} hold {r['hold']:.2f}")


if __name__ == "__main__":
    main()
