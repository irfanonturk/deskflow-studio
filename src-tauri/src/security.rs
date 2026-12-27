use std::{
    collections::HashMap,
    io::{Cursor, Write},
    net::IpAddr,
    sync::Mutex,
    time::{Duration, Instant},
};

use image::{ImageFormat, ImageReader};

pub const MAX_UPLOAD_BYTES: usize = 10 * 1024 * 1024;
pub const MAX_STORED_BYTES: usize = 20 * 1024 * 1024;
pub const MAX_IMAGE_PIXELS: u64 = 16_000_000;
pub const REQUEST_LIMIT: usize = 120;

pub struct SafeImage {
    pub bytes: Vec<u8>,
    pub extension: &'static str,
}

#[derive(Debug, PartialEq)]
pub enum ImageRejection {
    TooLarge,
    Unsupported,
    Invalid,
}

struct LimitedWriter(Vec<u8>);

impl Write for LimitedWriter {
    fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
        if self.0.len().saturating_add(bytes.len()) > MAX_STORED_BYTES {
            return Err(std::io::Error::other(
                "normalized image exceeds storage limit",
            ));
        }
        self.0.extend_from_slice(bytes);
        Ok(bytes.len())
    }
    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

pub fn image_content_type(bytes: &[u8]) -> Option<&'static str> {
    match image::guess_format(bytes).ok()? {
        ImageFormat::Png => Some("image/png"),
        ImageFormat::Jpeg => Some("image/jpeg"),
        ImageFormat::WebP => Some("image/webp"),
        _ => None,
    }
}

pub fn normalize_image(bytes: &[u8]) -> Result<SafeImage, ImageRejection> {
    if bytes.len() > MAX_UPLOAD_BYTES {
        return Err(ImageRejection::TooLarge);
    }
    let format = image::guess_format(bytes).map_err(|_| ImageRejection::Unsupported)?;
    if !matches!(
        format,
        ImageFormat::Png | ImageFormat::Jpeg | ImageFormat::WebP
    ) {
        return Err(ImageRejection::Unsupported);
    }
    let (width, height) = ImageReader::with_format(Cursor::new(bytes), format)
        .into_dimensions()
        .map_err(|_| ImageRejection::Invalid)?;
    if width == 0 || height == 0 || u64::from(width) * u64::from(height) > MAX_IMAGE_PIXELS {
        return Err(ImageRejection::TooLarge);
    }
    let mut reader = ImageReader::with_format(Cursor::new(bytes), format);
    let mut limits = image::Limits::default();
    limits.max_image_width = Some(8192);
    limits.max_image_height = Some(8192);
    limits.max_alloc = Some(96 * 1024 * 1024);
    reader.limits(limits);
    let decoded = reader.decode().map_err(|_| ImageRejection::Invalid)?;
    let mut output = LimitedWriter(Vec::new());
    let (extension, result) = if format == ImageFormat::Jpeg {
        let rgb = decoded.to_rgb8();
        let mut encoder = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut output, 90);
        (
            "jpg",
            encoder.encode(rgb.as_raw(), width, height, image::ExtendedColorType::Rgb8),
        )
    } else {
        let rgba = decoded.to_rgba8();
        use image::ImageEncoder;
        (
            "png",
            image::codecs::png::PngEncoder::new(&mut output).write_image(
                rgba.as_raw(),
                width,
                height,
                image::ExtendedColorType::Rgba8,
            ),
        )
    };
    result.map_err(|_| ImageRejection::Invalid)?;
    Ok(SafeImage {
        bytes: output.0,
        extension,
    })
}

pub fn validate_stored_image(bytes: &[u8]) -> anyhow::Result<()> {
    anyhow::ensure!(bytes.len() <= MAX_STORED_BYTES, "Yedek fotografi cok buyuk");
    let format = image::guess_format(bytes)?;
    anyhow::ensure!(
        matches!(
            format,
            ImageFormat::Jpeg | ImageFormat::Png | ImageFormat::WebP
        ),
        "Yedek yalniz JPEG, PNG veya WebP fotograf icerebilir"
    );
    let (width, height) = ImageReader::with_format(Cursor::new(bytes), format).into_dimensions()?;
    anyhow::ensure!(
        u64::from(width) * u64::from(height) <= MAX_IMAGE_PIXELS,
        "Yedek fotograf cozunurlugu cok buyuk"
    );
    let mut reader = ImageReader::with_format(Cursor::new(bytes), format);
    let mut limits = image::Limits::default();
    limits.max_image_width = Some(8192);
    limits.max_image_height = Some(8192);
    limits.max_alloc = Some(96 * 1024 * 1024);
    reader.limits(limits);
    reader.decode()?;
    Ok(())
}

/// Fixed-size bookkeeping prevents an unbounded list of source addresses.
#[derive(Default)]
pub struct RateLimiter(Mutex<HashMap<IpAddr, (Instant, usize)>>);

impl RateLimiter {
    pub fn allow(&self, address: IpAddr) -> bool {
        let now = Instant::now();
        let mut entries = self.0.lock().unwrap_or_else(|p| p.into_inner());
        entries.retain(|_, (start, _)| now.duration_since(*start) < Duration::from_secs(60));
        if !entries.contains_key(&address) && entries.len() >= 256 {
            return false;
        }
        let limit = if address.is_loopback() {
            600
        } else {
            REQUEST_LIMIT
        };
        let (_, count) = entries.entry(address).or_insert((now, 0));
        *count += 1;
        *count <= limit
    }
}

pub fn is_private_client(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(ip) => ip.is_loopback() || ip.is_private() || ip.is_link_local(),
        IpAddr::V6(ip) => ip.is_loopback(),
    }
}

pub fn sample_image() -> Result<Vec<u8>, image::ImageError> {
    let mut img = image::RgbImage::from_pixel(900, 620, image::Rgb([247, 245, 240]));
    for (x, y, pixel) in img.enumerate_pixels_mut() {
        if (80..820).contains(&x) && (60..560).contains(&y) {
            *pixel = image::Rgb([255, 255, 255]);
        }
        if ((448..453).contains(&x) && (100..510).contains(&y))
            || ((120..780).contains(&x) && (468..473).contains(&y))
        {
            *pixel = image::Rgb([18, 20, 23]);
        }
        let curve = 230.0 + ((f64::from(x) - 450.0) / 19.0).powi(2);
        if (150..750).contains(&x) && (f64::from(y) - curve).abs() < 4.0 {
            *pixel = image::Rgb([185, 111, 74]);
        }
    }
    let mut bytes = Cursor::new(Vec::new());
    image::DynamicImage::ImageRgb8(img).write_to(&mut bytes, ImageFormat::Png)?;
    Ok(bytes.into_inner())
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::GenericImageView;
    #[test]
    fn rejects_markup_and_unsupported_images() {
        assert!(matches!(
            normalize_image(b"<html><script>bad</script></html>"),
            Err(ImageRejection::Unsupported)
        ));
        assert!(matches!(
            normalize_image(b"<svg xmlns='http://www.w3.org/2000/svg'/>"),
            Err(ImageRejection::Unsupported)
        ));
        assert_eq!(image_content_type(b"<html>"), None);
    }
    #[test]
    fn rejects_truncated_and_oversized_uploads() {
        assert!(normalize_image(b"\x89PNG\r\n\x1a\nnot-an-image").is_err());
        assert!(matches!(
            normalize_image(&vec![0; MAX_UPLOAD_BYTES + 1]),
            Err(ImageRejection::TooLarge)
        ));
    }
    #[test]
    fn normalizes_pixels_and_strips_trailing_content() {
        let original = sample_image().unwrap();
        let mut with_trailer = original.clone();
        with_trailer.extend_from_slice(b"<script>trailer</script>");
        let clean = normalize_image(&with_trailer).unwrap();
        assert_eq!(image_content_type(&clean.bytes), Some("image/png"));
        assert!(!clean.bytes.windows(8).any(|w| w == b"<script>"));
        assert_eq!(
            image::load_from_memory(&original).unwrap().dimensions(),
            image::load_from_memory(&clean.bytes).unwrap().dimensions()
        );
    }
    #[test]
    fn request_buckets_are_per_address_and_bounded() {
        let limiter = RateLimiter::default();
        let address = "192.168.1.10".parse().unwrap();
        for _ in 0..REQUEST_LIMIT {
            assert!(limiter.allow(address));
        }
        assert!(!limiter.allow(address));
        assert!(limiter.allow("192.168.1.11".parse().unwrap()));
        assert!(!is_private_client("8.8.8.8".parse().unwrap()));
    }
}
