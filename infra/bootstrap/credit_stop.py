"""Turns a site off when far more is downloaded than players could need. Runs every 5 minutes, see main.tf."""
import json
import os
from datetime import datetime, timedelta, timezone

import boto3


def is_flooded(cloudwatch, site, limits):
    """Whether one of the numbers was over its limit three times within an hour."""
    now = datetime.now(timezone.utc)
    for metric, limit in limits.items():
        points = cloudwatch.get_metric_statistics(
            Namespace="AWS/CloudFront",
            MetricName=metric,
            Dimensions=[{"Name": "DistributionId", "Value": site}, {"Name": "Region", "Value": "Global"}],
            StartTime=now - timedelta(hours=1),
            EndTime=now,
            Period=300,
            Statistics=["Sum"],
        )["Datapoints"]
        if sum(p["Sum"] > limit for p in points) >= 3:
            return True
    return False


def turn_off(site):
    cloudfront = boto3.client("cloudfront")
    found = cloudfront.get_distribution_config(Id=site)
    config = found["DistributionConfig"]
    if not config["Enabled"]:
        return
    config["Enabled"] = False
    cloudfront.update_distribution(Id=site, IfMatch=found["ETag"], DistributionConfig=config)
    boto3.client("sns").publish(
        TopicArn=os.environ["TOPIC"],
        Subject=f"Kammelhom: {site} was turned off",
        Message=f"The site {config['Comment']} ({site}) was turned off to save the credits, because far too much was downloaded. "
        "To turn it on again, wait an hour and release it once more on GitHub.",
    )


def handler(event, _context):
    # {"stop": "<id>"} turns one off by hand
    if event.get("stop"):
        return turn_off(event["stop"])
    cloudwatch = boto3.client("cloudwatch", region_name="us-east-1")  # where CloudFront counts
    for site in json.loads(os.environ["SITES"]):
        if is_flooded(cloudwatch, site, json.loads(os.environ["LIMITS"])):
            turn_off(site)
