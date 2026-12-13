// Fixed when static page is built, not read per render: render stays pure.
const YEAR = new Date().getFullYear();

export default function Footer() {
  return (
    <footer className="w-full py-4 px-3 sm:px-6 bg-slate-50 border-t border-slate-200 mt-auto">
      <div className="container mx-auto max-sm:px-0 flex flex-col md:flex-row justify-between items-center text-sm text-slate-500">
        <div className="mb-2 md:mb-0">
          <p>© {YEAR} Via Network. All rights reserved.</p>
        </div>

        <div className="flex flex-wrap justify-center items-center gap-4 sm:gap-6">
          <a
            href="https://docs.vianetwork.xyz/"
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-primary transition-colors"
          >
            Documentation
          </a>
          <a
            href="https://discord.gg/ReS5cz8M6H"
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-primary transition-colors"
          >
            Discord
          </a>
          <a
            href="https://x.com/buildonvia"
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-primary transition-colors"
          >
            X
          </a>
          <a
            href="https://github.com/vianetwork"
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-primary transition-colors"
          >
            GitHub
          </a>
          <a
            href="https://t.me/vianetwork_xyz"
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-primary transition-colors"
          >
            Telegram
          </a>
        </div>
      </div>
    </footer>
  );
}
