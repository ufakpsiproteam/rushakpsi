/** @type {import('next').NextConfig} */
const nextConfig = {
  // The public landing page is a self-contained static HTML file.
  async rewrites() {
    return [{ source: '/', destination: '/rush.html' }]
  },
}

module.exports = nextConfig
