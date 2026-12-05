"""Cloud Run instance count and billable instance time per revision, per minute (task-20 spike).
Usage: python deploy/run-metrics.py <project> [minutes=90]
Reads Cloud Monitoring with the caller's gcloud credentials. Throwaway."""
import datetime as dt, json, subprocess, sys, urllib.parse, urllib.request
from collections import defaultdict

project, minutes = sys.argv[1], int(sys.argv[2]) if len(sys.argv) > 2 else 90
token = subprocess.run("gcloud auth print-access-token", shell=True, capture_output=True, text=True).stdout.strip()
end = dt.datetime.now(dt.timezone.utc)
start = end - dt.timedelta(minutes=minutes)

def series(metric, aligner):
    q = urllib.parse.urlencode({
        "filter": f'metric.type="{metric}" AND resource.type="cloud_run_revision"',
        "interval.startTime": start.isoformat(), "interval.endTime": end.isoformat(),
        "aggregation.alignmentPeriod": "60s", "aggregation.perSeriesAligner": aligner,
    })
    req = urllib.request.Request(f"https://monitoring.googleapis.com/v3/projects/{project}/timeSeries?{q}", headers={"Authorization": f"Bearer {token}"})
    return json.load(urllib.request.urlopen(req)).get("timeSeries", [])

rows = defaultdict(dict)
for s in series("run.googleapis.com/container/instance_count", "ALIGN_MAX"):
    rev, state = s["resource"]["labels"]["revision_name"], s["metric"]["labels"].get("state", "?")
    for p in s["points"]:
        t = p["interval"]["endTime"][11:16]
        rows[(rev, t)][f"instances_{state}"] = int(p["value"].get("int64Value", p["value"].get("doubleValue", 0)))
for s in series("run.googleapis.com/container/billable_instance_time", "ALIGN_SUM"):
    rev = s["resource"]["labels"]["revision_name"]
    for p in s["points"]:
        t = p["interval"]["endTime"][11:16]
        rows[(rev, t)]["billable_s"] = round(float(p["value"].get("doubleValue", 0)), 1)

print("revision                 minute(UTC)  active idle  billable_s")
for (rev, t) in sorted(rows):
    r = rows[(rev, t)]
    print(f"{rev:24} {t:12} {r.get('instances_active', '-'):>6} {r.get('instances_idle', '-'):>4}  {r.get('billable_s', '-'):>10}")
