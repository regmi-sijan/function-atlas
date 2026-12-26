"""Make a fake photon-pair mass spectrum with a pion peak on a smooth background."""
import argparse
import csv
import random

PION_MASS = 0.135


def parse_args():
    parser = argparse.ArgumentParser()
    parser.add_argument("--events", type=int, default=1000)
    parser.add_argument("--out", default="masses.csv")
    return parser.parse_args()


def signal_mass(width=0.012):
    """Draw one mass from the pion peak."""
    return random.gauss(PION_MASS, width)


def background_mass():
    """Draw one mass from the falling background."""
    return random.expovariate(4.0)


def make_event(signal_fraction):
    # Decide whether this pair comes from a pion or from two unrelated photons.
    if random.random() < signal_fraction:
        return signal_mass(), "signal"
    return background_mass(), "background"


def write_events(path, events):
    with open(path, "w", newline="") as handle:
        writer = csv.writer(handle)
        writer.writerow(["mass_gev", "source"])
        for mass, source in events:
            writer.writerow([f"{mass:.5f}", source])


def main():
    args = parse_args()
    if args.events < 1:
        raise ValueError("--events must be positive")
    random.seed(1)
    events = [make_event(0.3) for _ in range(args.events)]
    write_events(args.out, events)
    print(f"Wrote {len(events)} events to {args.out}")


if __name__ == "__main__":
    main()
