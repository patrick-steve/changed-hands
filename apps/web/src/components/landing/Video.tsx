import { CLAIMS } from "./claims";

// The demo video slot (-77): nothing renders until CLAIMS.VIDEO.url is set, then a 16:9 player
// sits right under the hero. A .mp4/.webm plays in <video>; YouTube and Loom share links become embeds.
function embedUrl(url: string): string {
  const yt = url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/)([\w-]{6,})/);
  if (yt) return `https://www.youtube-nocookie.com/embed/${yt[1]}`;
  const loom = url.match(/loom\.com\/share\/([\w-]+)/);
  if (loom) return `https://www.loom.com/embed/${loom[1]}`;
  return url;
}

export function Video() {
  const url = CLAIMS.VIDEO.url;
  if (!url) return null;
  const file = /\.(mp4|webm)(\?|$)/i.test(url);
  return (
    <section className="section" id="video" aria-labelledby="video-h">
      <div className="wrap">
        <div className="section-head">
          <h2 id="video-h">
            Watch the <span className="lp-nowrap">3-minute</span> demo.
          </h2>
        </div>
        <div className="lp-video">
          {file ? (
            <video src={url} controls preload="metadata" playsInline />
          ) : (
            <iframe
              src={embedUrl(url)}
              title="Soter: the 3-minute demo"
              allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
              allowFullScreen
              loading="lazy"
            />
          )}
        </div>
      </div>
    </section>
  );
}
