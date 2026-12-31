# Shared by http.conf and https.conf.
client_max_body_size 30m;
server_tokens off;
gzip on; gzip_types text/css application/javascript application/json image/svg+xml; gzip_min_length 1024;

proxy_http_version 1.1;
proxy_set_header Host $host;
proxy_set_header X-Real-IP $remote_addr;
# Only this proxy's own view of the visitor is passed on. A forwarded header sent by the visitor is replaced, so rate limits cannot be dodged.
proxy_set_header X-Forwarded-For $remote_addr;
proxy_set_header X-Forwarded-Proto $app_scheme;

# The API limits each signed-in person. This only stops floods, because one office shares one address.
location /api/ { limit_req zone=api burst=600 nodelay; proxy_pass http://api:4000; proxy_read_timeout 120s; }
location /ws { proxy_pass http://api:4000; proxy_set_header Upgrade $http_upgrade; proxy_set_header Connection "upgrade"; proxy_read_timeout 3600s; }
location /_next/static/ { proxy_pass http://web:3000; add_header Cache-Control "public, max-age=31536000, immutable"; }
location / { proxy_pass http://web:3000; }
