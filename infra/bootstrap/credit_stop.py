"""Turns a site off when far more is downloaded than players could need. CloudWatch calls it, see main.tf."""
import os

import boto3


def handler(event, _context):
    name = event["alarmData"]["alarmName"]  # kammelhom-flood-<distribution>-<what>
    site = name.split("-")[2]
    cloudfront = boto3.client("cloudfront")
    found = cloudfront.get_distribution_config(Id=site)
    config = found["DistributionConfig"]
    if not config["Enabled"]:
        return
    config["Enabled"] = False
    cloudfront.update_distribution(Id=site, IfMatch=found["ETag"], DistributionConfig=config)
    topic = os.environ["TOPIC"]
    boto3.client("sns", region_name=topic.split(":")[3]).publish(
        TopicArn=topic,
        Subject=f"Kammelhom: {config['Comment']} was turned off",
        Message=f"Far too much was downloaded ({name}), so {config['Comment']} was turned off to save the credits. "
        "To turn it on again, release it once more on GitHub.",
    )
