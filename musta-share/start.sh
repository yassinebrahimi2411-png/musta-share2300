#!/bin/sh
cd "$(dirname "$0")"
command -v node >/dev/null || { echo "Node.js 18+ is required: https://nodejs.org"; exit 1; }
export ADMIN_USER=admin RESET_ADMIN=1
printf "Choose the admin password (at least 10 characters): "; read ADMIN_PASSWORD; export ADMIN_PASSWORD
printf "Anthropic API key for the live AI (Enter to skip): "; read ANTHROPIC_API_KEY; export ANTHROPIC_API_KEY
echo "Public site: http://localhost:3000/   Admin: http://localhost:3000/admin   (user: admin)"
node server.js
