//! The terminal's bytes and text in the encoding the user chose: output
//! decoded as it streams (a character split between two packets is kept
//! for the next one), input encoded back.

use encoding_rs::{Decoder, Encoding, UTF_8};

pub struct TextCodec {
    encoding: &'static Encoding,
    decoder: Decoder,
}

impl TextCodec {
    /// A codec for `label` (`UTF-8`, `GBK`, `Big5` …); UTF-8 when it is unknown.
    pub fn new(label: &str) -> Self {
        let encoding = Encoding::for_label(label.as_bytes()).unwrap_or(UTF_8);
        Self { encoding, decoder: encoding.new_decoder() }
    }

    /// The text of the next `bytes` of output; bytes that end mid-character wait for the rest.
    pub fn decode(&mut self, bytes: &[u8]) -> String {
        let capacity = self.decoder.max_utf8_buffer_length(bytes.len()).unwrap_or(bytes.len() * 3 + 4);
        let mut out = String::with_capacity(capacity);
        let _ = self.decoder.decode_to_string(bytes, &mut out, false);
        out
    }

    /// `text` as the server expects its bytes.
    pub fn encode(&self, text: &str) -> Vec<u8> {
        if self.encoding == UTF_8 {
            text.as_bytes().to_vec()
        } else {
            self.encoding.encode(text).0.into_owned()
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_a_split_character_for_the_next_chunk() {
        let mut codec = TextCodec::new("UTF-8");
        let bytes = "你好".as_bytes();
        assert_eq!(codec.decode(&bytes[..4]), "你");
        assert_eq!(codec.decode(&bytes[4..]), "好");
    }

    #[test]
    fn round_trips_gbk() {
        let mut codec = TextCodec::new("GBK");
        let bytes = codec.encode("中文");
        assert_eq!(bytes.len(), 4);
        assert_eq!(codec.decode(&bytes), "中文");
    }
}
