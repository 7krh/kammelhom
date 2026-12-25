#!/usr/bin/env bash
# Puts one image on a site: bash infra/deploy.sh dev|prod
# The pages and the Lambdas come out of the image, so dev and the real site get the very same files.
# Needs `terraform init`, TF_VAR_image, TF_VAR_awake and a sign-in to AWS and to the image store. Used by the workflows.
set -euo pipefail
cd "$(dirname "$0")/.."
site=$1
files=$(mktemp -d)
tf() { terraform -chdir="infra/envs/$site" "$@"; }

# Nothing of the image runs, so it does not matter that it is made for Arm
box=$(docker create --platform linux/arm64 "$TF_VAR_image")
trap 'docker rm "$box" > /dev/null' EXIT
docker cp "$box:/app/client/dist" "$files/pages"
if ! docker cp "$box:/app/server/dist-lambda" "$files/lambdas"; then
  # Images from before the Lambdas can still be put to sleep: nobody reaches these
  [ "$TF_VAR_awake" = false ] || exit 1
  for name in players admin worker; do
    mkdir -p "$files/lambdas/$name"
    echo 'export const handler = async () => { throw new Error("asleep"); };' > "$files/lambdas/$name/index.mjs"
  done
fi
if [ "$TF_VAR_awake" = true ] && ! [ -f "$files/lambdas/admin/admin.html" -a -f "$files/lambdas/admin/404.html" ]; then
  echo "::error::The admin Lambda has no pages"; exit 1
fi
for name in players admin worker; do (cd "$files/lambdas/$name" && zip -qrX "../$name.zip" .); done

export TF_VAR_bundles="$files/lambdas"
TF_VAR_release=$(docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$box" | sed -n 's/^RELEASE=//p')
TF_VAR_site_url=$(tf output -raw url 2> /dev/null || true)
export TF_VAR_release TF_VAR_site_url

bucket="kammelhom-$site-pages-$(aws sts get-caller-identity --query Account --output text)"
day='public, max-age=86400'
forever='public, max-age=31536000, immutable'

# What differs is handled apart: the two pages that name the scripts, and everything under assets/. The admin Lambda has admin.html
mkdir "$files/start"
mv "$files/pages/index.html" "$files/pages/admin.html" "$files/start"
mv "$files/pages/assets" "$files/assets"
unknown=$(find "$files/pages" "$files/assets" -type f | grep -vE '\.(js|css|json|svg|png|jpg|webp|m4a|wav|woff2|html|txt|xml)$' || true)
[ -z "$unknown" ] || { echo "::error::Say in infra/deploy.sh what these are: $unknown"; exit 1; }

upload() { # <folder> <where to> <ending> <type> <how long browsers keep it>
  aws s3 cp "$files/$1" "s3://$bucket/$2" --recursive --only-show-errors --exclude '*' --include "*.$3" --content-type "$4" --cache-control "$5"
}

# The workflows let only one job at a time change dev, so a lock that is still there belongs to one that was cancelled
if [ "$site" = dev ]; then
  aws s3 rm "$(jq -r '.backend.config | "s3://\(.bucket)/\(.key).tflock"' infra/envs/dev/.terraform/terraform.tfstate)" --only-show-errors
fi

# Before the servers change. Nothing is deleted: pages that are still open ask for the files of their own release
upload_assets() {
  upload assets assets/ js 'text/javascript; charset=utf-8' "$forever" # their names change with the content
  upload assets assets/ css 'text/css; charset=utf-8' "$forever"
  upload assets assets/ json application/json "$day"
  upload assets assets/ svg image/svg+xml "$day"
  upload assets assets/ png image/png "$day"
  upload assets assets/ jpg image/jpeg "$day"
  upload assets assets/ webp image/webp "$day"
  upload assets assets/ m4a audio/mp4 "$day"
  upload assets assets/ wav audio/wav "$day"
  upload assets assets/ woff2 font/woff2 "$day"
}

# Last: one of these names the scripts of the new release. Link previews need the full address of their picture
upload_pages() { # <address of the site>
  upload pages '' css 'text/css; charset=utf-8' "$day"
  upload pages '' svg image/svg+xml "$day"
  upload pages '' jpg image/jpeg "$day"
  upload pages '' txt 'text/plain; charset=utf-8' "$day"
  upload pages '' xml 'application/xml; charset=utf-8' "$day"
  upload pages '' html 'text/html; charset=utf-8' "$day"
  sed "s|__SITE_URL__|$1|g" "$files/start/index.html" > "$files/index.html"
  aws s3 cp "$files/index.html" "s3://$bucket/index.html" --only-show-errors --content-type 'text/html; charset=utf-8' --cache-control no-cache
}

if [ "$TF_VAR_awake" = true ]; then
  # Only the first time: CloudFront must find the pages and the new game servers ready when it turns to them
  if ! aws s3api head-object --bucket "$bucket" --key index.html > /dev/null 2>&1; then
    tf apply -input=false -auto-approve -target=module.game.aws_s3_bucket_policy.pages -target=module.game.module.live
    first=true
  fi
  upload_assets
  if [ "${first:-}" = true ]; then upload_pages "$TF_VAR_site_url"; fi
fi

tf apply -input=false -auto-approve
url=$(tf output -raw url)
if [ -z "$TF_VAR_site_url" ]; then
  # A new site learns its address only now
  export TF_VAR_site_url="$url"
  tf apply -input=false -auto-approve
fi

if [ "$TF_VAR_awake" = true ]; then
  # Somebody turned the game server off in /admin (server/src/admin/gameServer.ts), and Terraform leaves the number alone
  count=$(aws ecs describe-services --cluster "kammelhom-$site" --services game --query 'services[0].desiredCount' --output text)
  if [ "$count" = 0 ]; then
    aws ecs update-service --cluster "kammelhom-$site" --service game --desired-count 1 --query service.serviceName --output text
    aws ecs wait services-stable --cluster "kammelhom-$site" --services game
  fi
  upload_pages "$url"
  # Every release uploads all its files again, so what is this old belongs to none of the last ones
  aws s3api list-objects-v2 --bucket "$bucket" --prefix assets/ --output text \
    --query "Contents[?LastModified<'$(date -u -d '90 days ago' +%FT%TZ)'].[Key]" | { grep '^assets/' || true; } |
    while read -r key; do aws s3 rm "s3://$bucket/$key" --only-show-errors; done
fi

if [ -n "${GITHUB_OUTPUT:-}" ]; then
  echo "url=$url" >> "$GITHUB_OUTPUT"
  echo "Site: $url" >> "$GITHUB_STEP_SUMMARY"
fi
