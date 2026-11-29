"""
Guragon Ocean Saga Scraper & Asset Downloader
ดึงข้อมูลและรูปภาพจาก guragon.com อย่างปลอดภัย ไม่ให้โดนบล็อก IP
รองรับการหยุดและทำต่อ (Resume) พร้อมระบบบันทึกความคืบหน้าอัตโนมัติ
"""

import os
import sys
import json
import time
import random
import argparse
import requests
from bs4 import BeautifulSoup
from urllib.parse import urljoin

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(BASE_DIR, "ข้อมูล")
ASSETS_DIR = os.path.join(BASE_DIR, "assets")

GURAGON_BASE = "https://guragon.com"

HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9,th;q=0.8",
    "Referer": "https://guragon.com/ocean-saga/",
}

class PoliteScraper:
    def __init__(self, min_delay=1.0, max_delay=1.8):
        self.min_delay = min_delay
        self.max_delay = max_delay
        self.session = requests.Session()
        self.session.headers.update(HEADERS)
        os.makedirs(DATA_DIR, exist_ok=True)
        os.makedirs(ASSETS_DIR, exist_ok=True)

    def sleep_jitter(self, custom_min=None, custom_max=None):
        low = custom_min if custom_min is not None else self.min_delay
        high = custom_max if custom_max is not None else self.max_delay
        delay = random.uniform(low, high)
        time.sleep(delay)

    def safe_get(self, url, max_retries=3):
        for attempt in range(max_retries):
            try:
                self.sleep_jitter()
                resp = self.session.get(url, timeout=20)
                if resp.status_code == 200:
                    return resp
                elif resp.status_code in (429, 503):
                    wait_time = (attempt + 1) * 15
                    print(f"  [Rate Limit / Busy] Status {resp.status_code}. Waiting {wait_time}s...")
                    time.sleep(wait_time)
                else:
                    print(f"  [Warning] HTTP {resp.status_code} for {url}")
                    return None
            except Exception as e:
                print(f"  [Error] Attempt {attempt+1}/{max_retries} failed for {url}: {e}")
                time.sleep((attempt + 1) * 5)
        return None

    def download_image(self, rel_or_abs_url, dest_folder, custom_filename=None):
        if not rel_or_abs_url:
            return ""
        
        full_url = urljoin(GURAGON_BASE, rel_or_abs_url) if not rel_or_abs_url.startswith("http") else rel_or_abs_url
        filename = custom_filename or os.path.basename(rel_or_abs_url.split("?")[0])
        if not filename:
            return ""
        
        os.makedirs(dest_folder, exist_ok=True)
        local_path = os.path.join(dest_folder, filename)

        if os.path.exists(local_path) and os.path.getsize(local_path) > 0:
            # Already downloaded
            return os.path.relpath(local_path, BASE_DIR).replace("\\", "/")

        try:
            self.sleep_jitter(0.3, 0.7)
            resp = self.session.get(full_url, timeout=20)
            if resp.status_code == 200 and len(resp.content) > 0:
                with open(local_path, "wb") as f:
                    f.write(resp.content)
                return os.path.relpath(local_path, BASE_DIR).replace("\\", "/")
        except Exception as e:
            print(f"  [Image Error] Failed to download {full_url}: {e}")
        return ""

    def parse_card_grid(self, soup):
        info_data = {}
        for g in soup.find_all("div", class_="character-info-grid"):
            for span in g.find_all("span"):
                k = span.find("small")
                v = span.find("strong")
                if k:
                    key = k.get_text().strip()
                    val = v.get_text().strip() if v else ""
                    if key:
                        info_data[key] = val
        return info_data

    def parse_skills(self, soup):
        skills = []
        for item in soup.find_all("div", class_="skill-item"):
            title = item.find(class_="skill-item-title")
            title_text = title.get_text().strip() if title else ""
            copy = item.find(class_="skill-item-copy") or item.find("p")
            copy_text = copy.get_text().strip() if copy else ""
            
            # check image in skill
            img = item.find("img")
            img_src = img["src"] if img and img.get("src") else ""
            
            skills.append({
                "title": title_text,
                "desc": copy_text,
                "icon": img_src
            })
        return skills

    # ================= 1. TIER LIST =================
    def scrape_tier_list(self):
        print("\n" + "="*50)
        print(">>> [1/6] ดึงข้อมูล Tier List (Guragon)")
        print("="*50)
        
        url = f"{GURAGON_BASE}/ocean-saga/tier-list"
        resp = self.safe_get(url)
        if not resp:
            print("Failed to fetch tier list")
            return

        soup = BeautifulSoup(resp.text, "html.parser")
        tier_data = {
            "source_url": url,
            "scraped_at": time.strftime("%Y-%m-%d %H:%M:%S"),
            "tiers": {}
        }

        cards = soup.find_all("article", class_="character-card")
        print(f"พบตัวละครบนหน้า Tier List ทั้งหมด {len(cards)} ตัว")

        for card in cards:
            link_tag = card.find("a")
            slug = link_tag["href"].split("/")[-1] if link_tag else ""
            name = card.find(["h3", "h4"]).get_text().strip() if card.find(["h3", "h4"]) else ""
            
            tier_badge = card.find(class_=lambda x: x and "tier-badge" in x)
            tier_text = tier_badge.get_text().strip() if tier_badge else "Unranked"

            # attributes
            element = card.get("data-element", "")
            profession = card.get("data-profession", "")
            rarity = card.get("data-rarity", "")

            # image
            img_tag = card.find("img")
            img_src = img_tag["src"] if img_tag and img_tag.get("src") else ""

            char_entry = {
                "name": name,
                "slug": slug,
                "tier": tier_text,
                "element": element,
                "profession": profession,
                "rarity": rarity,
                "image_url": urljoin(GURAGON_BASE, img_src) if img_src else ""
            }

            tier_data["tiers"].setdefault(tier_text, []).append(char_entry)

        out_path = os.path.join(DATA_DIR, "tier_list_guragon.json")
        with open(out_path, "w", encoding="utf-8") as f:
            json.dump(tier_data, f, ensure_ascii=False, indent=2)
        print(f"บันทึกข้อมูล Tier List เรียบร้อย: {out_path}")

    # ================= 2. STONES =================
    def scrape_stones(self):
        print("\n" + "="*50)
        print(">>> [2/6] ดึงข้อมูล Stones (หินอัปเกรด)")
        print("="*50)

        url = f"{GURAGON_BASE}/ocean-saga/stones"
        resp = self.safe_get(url)
        if not resp:
            return

        soup = BeautifulSoup(resp.text, "html.parser")
        cards = soup.find_all("article", class_="collection-stones-card")
        print(f"พบหินทั้งหมด {len(cards)} ชนิด")

        stones_list = []
        dest_folder = os.path.join(ASSETS_DIR, "stones")

        for idx, card in enumerate(cards, 1):
            name = card.find(["h3", "h4"]).get_text().strip() if card.find(["h3", "h4"]) else ""
            link = card.find("a")["href"] if card.find("a") else ""
            img = card.find("img")["src"] if card.find("img") else ""
            rarity = card.get("data-rarity", "")

            print(f"  [{idx}/{len(cards)}] ดึงข้อมูล {name}...")
            local_img = self.download_image(img, dest_folder)

            detail_data = {
                "name": name,
                "slug": link.split("/")[-1],
                "url": urljoin(GURAGON_BASE, link),
                "rarity": rarity,
                "image_local": local_img,
                "image_url": urljoin(GURAGON_BASE, img) if img else ""
            }

            # Fetch detail
            if link:
                detail_resp = self.safe_get(urljoin(GURAGON_BASE, link))
                if detail_resp:
                    detail_soup = BeautifulSoup(detail_resp.text, "html.parser")
                    detail_data["info"] = self.parse_card_grid(detail_soup)
                    detail_data["skills"] = self.parse_skills(detail_soup)

            stones_list.append(detail_data)

        out_path = os.path.join(DATA_DIR, "stones.json")
        with open(out_path, "w", encoding="utf-8") as f:
            json.dump(stones_list, f, ensure_ascii=False, indent=2)
        print(f"บันทึกข้อมูล Stones เรียบร้อย: {out_path}")

    # ================= 3. HAKI =================
    def scrape_haki(self):
        print("\n" + "="*50)
        print(">>> [3/6] ดึงข้อมูล Haki (ฮาคิ)")
        print("="*50)

        url = f"{GURAGON_BASE}/ocean-saga/haki"
        resp = self.safe_get(url)
        if not resp:
            return

        soup = BeautifulSoup(resp.text, "html.parser")
        cards = soup.find_all("article", class_="collection-haki-card")
        print(f"พบฮาคิทั้งหมด {len(cards)} ชนิด")

        haki_list = []
        dest_folder = os.path.join(ASSETS_DIR, "haki")

        for idx, card in enumerate(cards, 1):
            name = card.find(["h3", "h4"]).get_text().strip() if card.find(["h3", "h4"]) else ""
            link = card.find("a")["href"] if card.find("a") else ""
            img = card.find("img")["src"] if card.find("img") else ""

            print(f"  [{idx}/{len(cards)}] ดึงข้อมูล {name}...")
            local_img = self.download_image(img, dest_folder)

            detail_data = {
                "name": name,
                "slug": link.split("/")[-1],
                "url": urljoin(GURAGON_BASE, link),
                "image_local": local_img,
                "image_url": urljoin(GURAGON_BASE, img) if img else ""
            }

            # Fetch detail
            if link:
                detail_resp = self.safe_get(urljoin(GURAGON_BASE, link))
                if detail_resp:
                    detail_soup = BeautifulSoup(detail_resp.text, "html.parser")
                    detail_data["info"] = self.parse_card_grid(detail_soup)
                    detail_data["skills"] = self.parse_skills(detail_soup)

            haki_list.append(detail_data)

        out_path = os.path.join(DATA_DIR, "haki.json")
        with open(out_path, "w", encoding="utf-8") as f:
            json.dump(haki_list, f, ensure_ascii=False, indent=2)
        print(f"บันทึกข้อมูล Haki เรียบร้อย: {out_path}")

    # ================= 4. PETS =================
    def scrape_pets(self):
        print("\n" + "="*50)
        print(">>> [4/6] ดึงข้อมูล Pets (สัตว์เลี้ยง)")
        print("="*50)

        url = f"{GURAGON_BASE}/ocean-saga/pets"
        resp = self.safe_get(url)
        if not resp:
            return

        soup = BeautifulSoup(resp.text, "html.parser")
        cards = soup.find_all("article", class_="collection-pets-card")
        print(f"พบสัตว์เลี้ยงทั้งหมด {len(cards)} ชนิด")

        pets_list = []
        dest_folder = os.path.join(ASSETS_DIR, "pets")
        types_dest_folder = os.path.join(ASSETS_DIR, "icons")

        for idx, card in enumerate(cards, 1):
            name = card.find(["h3", "h4"]).get_text().strip() if card.find(["h3", "h4"]) else ""
            link = card.find("a")["href"] if card.find("a") else ""
            img = card.find("img")["src"] if card.find("img") else ""
            rarity = card.get("data-rarity", "")
            profession = card.get("data-profession", "")

            # icon image
            icon_span = card.find(class_="character-card-icon")
            icon_img = icon_span.find("img")["src"] if icon_span and icon_span.find("img") else ""

            print(f"  [{idx}/{len(cards)}] ดึงข้อมูล {name}...")
            local_img = self.download_image(img, dest_folder)
            local_icon = self.download_image(icon_img, types_dest_folder) if icon_img else ""

            detail_data = {
                "name": name,
                "slug": link.split("/")[-1],
                "url": urljoin(GURAGON_BASE, link),
                "rarity": rarity,
                "type": profession,
                "image_local": local_img,
                "image_url": urljoin(GURAGON_BASE, img) if img else "",
                "type_icon_local": local_icon
            }

            # Fetch detail
            if link:
                detail_resp = self.safe_get(urljoin(GURAGON_BASE, link))
                if detail_resp:
                    detail_soup = BeautifulSoup(detail_resp.text, "html.parser")
                    detail_data["info"] = self.parse_card_grid(detail_soup)
                    detail_data["skills"] = self.parse_skills(detail_soup)

            pets_list.append(detail_data)

        out_path = os.path.join(DATA_DIR, "pets.json")
        with open(out_path, "w", encoding="utf-8") as f:
            json.dump(pets_list, f, ensure_ascii=False, indent=2)
        print(f"บันทึกข้อมูล Pets เรียบร้อย: {out_path}")

    # ================= 5. CHARACTER ASSETS =================
    def download_character_assets(self):
        print("\n" + "="*50)
        print(">>> [5/6] ดาวน์โหลดรูปภาพและไอคอนตัวละครครบทั้ง 237 ตัว")
        print("="*50)

        chars_json = os.path.join(DATA_DIR, "characters_en.json")
        if not os.path.exists(chars_json):
            print(f"ไม่พบไฟล์ {chars_json}")
            return

        with open(chars_json, "r", encoding="utf-8") as f:
            chars = json.load(f)

        dest_folder = os.path.join(ASSETS_DIR, "characters")
        icons_folder = os.path.join(ASSETS_DIR, "icons")

        # Also get element icons from listing page
        resp = self.safe_get(f"{GURAGON_BASE}/ocean-saga/characters")
        if resp:
            soup = BeautifulSoup(resp.text, "html.parser")
            for icon_img in soup.find_all("img", src=lambda x: x and "faction" in x):
                self.download_image(icon_img["src"], icons_folder)

        total = len(chars)
        for idx, c in enumerate(chars, 1):
            name = c.get("name")
            p_url = c.get("portrait_url")
            if p_url:
                local_path = self.download_image(p_url, dest_folder)
                c["portrait_local"] = local_path
            if idx % 20 == 0 or idx == total:
                print(f"  ดาวน์โหลดรูปตัวละครแล้ว [{idx}/{total}]...")

        # Update local character files with local image path
        with open(chars_json, "w", encoding="utf-8") as f:
            json.dump(chars, f, ensure_ascii=False, indent=2)

        th_json = os.path.join(DATA_DIR, "characters_th.json")
        if os.path.exists(th_json):
            with open(th_json, "r", encoding="utf-8") as f:
                th_chars = json.load(f)
            url_map = {c["name"]: c.get("portrait_local", "") for c in chars}
            for tc in th_chars:
                if tc["name"] in url_map:
                    tc["portrait_local"] = url_map[tc["name"]]
            with open(th_json, "w", encoding="utf-8") as f:
                json.dump(th_chars, f, ensure_ascii=False, indent=2)

        print("ดาวน์โหลดรูปตัวละครเรียบร้อยและอัปเดตลงไฟล์ JSON สำเร็จ!")

    # ================= 6. ARTIFACTS =================
    def scrape_artifacts(self, resume=True):
        print("\n" + "="*50)
        print(">>> [6/6] ดึงข้อมูล Artifacts (อาร์ติแฟกต์ 447 ชิ้น)")
        print("="*50)

        out_path = os.path.join(DATA_DIR, "artifacts.json")
        partial_path = os.path.join(DATA_DIR, "artifacts_partial.json")

        existing_items = {}
        if resume and os.path.exists(partial_path):
            try:
                with open(partial_path, "r", encoding="utf-8") as f:
                    loaded = json.load(f)
                    existing_items = {item["slug"]: item for item in loaded}
                print(f"พบข้อมูลเดิมที่ดึงไว้แล้ว {len(existing_items)} ชิ้น (จะทำต่อจากจุดเดิม)")
            except Exception:
                pass

        url = f"{GURAGON_BASE}/ocean-saga/artifacts"
        resp = self.safe_get(url)
        if not resp:
            return

        soup = BeautifulSoup(resp.text, "html.parser")
        cards = soup.find_all("article", class_="collection-artifacts-card")
        total = len(cards)
        print(f"พบอาร์ติแฟกต์บนเว็บทั้งหมด {total} ชิ้น")

        dest_folder = os.path.join(ASSETS_DIR, "artifacts")
        results = []

        for idx, card in enumerate(cards, 1):
            name = card.find(["h3", "h4"]).get_text().strip() if card.find(["h3", "h4"]) else ""
            link = card.find("a")["href"] if card.find("a") else ""
            slug = link.split("/")[-1]
            img = card.find("img")["src"] if card.find("img") else ""
            rarity = card.get("data-rarity", "")
            element = card.get("data-element", "")

            # Check if already processed
            if resume and slug in existing_items and "skills" in existing_items[slug]:
                results.append(existing_items[slug])
                if idx % 50 == 0:
                    print(f"  ข้ามชิ้นที่ดึงแล้ว [{idx}/{total}] {name}")
                continue

            print(f"  [{idx}/{total}] ดึงข้อมูล {name} ({slug})...")
            local_img = self.download_image(img, dest_folder)

            detail_data = {
                "name": name,
                "slug": slug,
                "url": urljoin(GURAGON_BASE, link),
                "rarity": rarity,
                "element": element,
                "image_local": local_img,
                "image_url": urljoin(GURAGON_BASE, img) if img else ""
            }

            # Fetch detail
            if link:
                detail_resp = self.safe_get(urljoin(GURAGON_BASE, link))
                if detail_resp:
                    detail_soup = BeautifulSoup(detail_resp.text, "html.parser")
                    detail_data["info"] = self.parse_card_grid(detail_soup)
                    detail_data["skills"] = self.parse_skills(detail_soup)

            results.append(detail_data)

            # Save checkpoint every 10 items
            if len(results) % 10 == 0 or idx == total:
                with open(partial_path, "w", encoding="utf-8") as f:
                    json.dump(results, f, ensure_ascii=False, indent=2)

        # Final save
        with open(out_path, "w", encoding="utf-8") as f:
            json.dump(results, f, ensure_ascii=False, indent=2)

        if os.path.exists(partial_path):
            os.remove(partial_path)

        print(f"บันทึกข้อมูล Artifacts ครบ {len(results)} ชิ้น เรียบร้อย: {out_path}")


def main():
    parser = argparse.ArgumentParser(description="Guragon Ocean Saga Scraper")
    parser.add_argument("--tier-list", action="store_true", help="Scrape Tier List")
    parser.add_argument("--stones", action="store_true", help="Scrape Stones")
    parser.add_argument("--haki", action="store_true", help="Scrape Haki")
    parser.add_argument("--pets", action="store_true", help="Scrape Pets")
    parser.add_argument("--character-images", action="store_true", help="Download Character Images")
    parser.add_argument("--artifacts", action="store_true", help="Scrape Artifacts")
    parser.add_argument("--all", action="store_true", help="Scrape all data and images")

    args = parser.parse_args()
    scraper = PoliteScraper(min_delay=1.0, max_delay=1.8)

    if args.tier_list or args.all:
        scraper.scrape_tier_list()
    if args.stones or args.all:
        scraper.scrape_stones()
    if args.haki or args.all:
        scraper.scrape_haki()
    if args.pets or args.all:
        scraper.scrape_pets()
    if args.character_images or args.all:
        scraper.download_character_assets()
    if args.artifacts or args.all:
        scraper.scrape_artifacts()

    if not any(vars(args).values()):
        parser.print_help()

if __name__ == "__main__":
    main()
