"use client";

export default function PublishButton({ carId }: { carId: string }) {
  function publish() {
    const apiBase = window.location.origin;
    const url = `https://www.facebook.com/marketplace/create/vehicle?fillFromApp=${carId}&apiBase=${encodeURIComponent(apiBase)}`;
    window.open(url, "_blank");
  }

  return (
    <button onClick={publish} className="btn btn-accent">
      Опубликовать в Facebook
    </button>
  );
}
