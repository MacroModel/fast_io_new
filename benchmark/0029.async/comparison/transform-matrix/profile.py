"""Capture the same repeated public transform with Intel VTune hardware analysis and map sampled PCs to ELF lines."""
import argparse
import csv
import hashlib
import os
import subprocess
import sys
from pathlib import Path

VTUNE = Path('/opt/intel/oneapi/vtune/latest/bin64/vtune')
VIEWS = {
    'hotspots': ['-collect', 'hotspots', '-knob', 'sampling-mode=hw', '-knob', 'enable-stack-collection=false'],
    'uarch': ['-collect', 'uarch-exploration', '-knob', 'collect-memory-bandwidth=false'],
    'kernel': ['-collect-with', 'runsa', '-knob', 'event-mode=os', '-knob', 'enable-driverless-collection=true',
               '-knob', 'event-config=CPU_CLK_UNHALTED.THREAD:sa=180000,INST_RETIRED.ANY:sa=180000'],
}


def target(work, binary, plan):
    fixture = work/f'fixture-{plan}-4096.bin'
    # Amortize the untimed fixture reader over long requests in both publication-correct profiler builds.
    reps = 2048 if plan in ('A', 'B') else 512
    row = f'transmit 3 {plan} {plan} 4096 {reps} {fixture} {work}/profile-wire\n'
    n = 20 if plan in ('A', 'B') else 8
    job = subprocess.run(['taskset', '-c', '14', binary, work/'key.pem'], input=row*n,
                         env={**os.environ, 'MATRIX_CPU': '14'}, capture_output=True, text=True, check=True)
    rows = job.stdout.splitlines()
    if len(rows) != n or any(s.split()[2:] != ['1', '151552', str(fixture.stat().st_size)] for s in rows):
        raise RuntimeError('failed workload')
    if (work/'profile-wire').read_bytes() != fixture.read_bytes():
        raise RuntimeError('wire mismatch')


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('action', choices=('collect', 'target'))
    parser.add_argument('work', type=Path)
    parser.add_argument('name')
    parser.add_argument('plan')
    args = parser.parse_args()
    binary = args.work/args.name
    if args.action == 'target':
        target(args.work, binary, args.plan)
        return
    env = {**os.environ, 'DEBUGINFOD_URLS': '', 'TMPDIR': str(args.work)}
    for tag, options in VIEWS.items():
        out = args.work/'vtune-final'/f'{args.name}-{args.plan}-{tag}'
        out.mkdir(exist_ok=True, parents=True)
        if (out/'verified').exists():
            continue
        result = out/'raw'
        with (out/'collect.log').open('w') as log:
            def vt(*command):
                subprocess.run([VTUNE, *command], stdout=log, stderr=log, check=True, env=env)
            vt(*options, '-follow-child', '-source-search-dir', str(Path.cwd()), '-result-dir', result, '--',
               sys.executable, Path(__file__).resolve(), 'target', args.work, args.name, args.plan)
            base = ['-r', result, '-filter', 'process='+args.name, '-format', 'csv', '-csv-delimiter', 'comma']
            for kind, filename, options in (
                ('summary', 'summary', []), ('hotspots', 'functions', ['-group-by', 'function', '-limit', '0']),
                ('hw-events', 'modules', ['-group-by', 'module']),
                ('hw-events', 'instructions', ['-group-by', 'address', '-filter', 'module='+args.name])):
                if tag == 'kernel' and kind == 'summary':
                    continue
                vt('-report', kind, *base, *options, '-report-output', out/(filename+'.csv'))
            (out/'verified').write_text(hashlib.sha256(binary.read_bytes()).hexdigest()+'\n')
        print(out.name, flush=True)


if __name__ == '__main__':
    main()
