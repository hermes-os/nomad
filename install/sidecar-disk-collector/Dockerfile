FROM alpine:3.20
# util-linux for lsblk and mountpoint, jq to build the JSON document (see collect-disk-info.sh)
RUN apk add --no-cache util-linux bash jq
COPY collect-disk-info.sh /usr/local/bin/collect-disk-info.sh
RUN chmod +x /usr/local/bin/collect-disk-info.sh && mkdir -p /storage
WORKDIR /storage
CMD ["/usr/local/bin/collect-disk-info.sh"]
