"""Create only the explicitly selected private dev bucket; never change bucket policy."""
import os
import time
import boto3
from botocore.exceptions import ClientError, EndpointConnectionError

client = boto3.client("s3", endpoint_url=os.environ["CHAT_S3_ENDPOINT"],
                      aws_access_key_id=os.environ["CHAT_S3_ACCESS_KEY"],
                      aws_secret_access_key=os.environ["CHAT_S3_SECRET_KEY"], region_name="us-east-1")
bucket = os.environ["CHAT_S3_PRIVATE_BUCKET"]
for attempt in range(30):
    try:
        try:
            client.head_bucket(Bucket=bucket)
        except ClientError as error:
            if str(error.response["Error"]["Code"]) not in {"404", "NoSuchBucket", "NotFound"}:
                raise
            client.create_bucket(Bucket=bucket)
        print("Private catalog bucket is ready; no public policy applied.")
        break
    except EndpointConnectionError:
        if attempt == 29:
            raise
        time.sleep(2)
