package com.vidorax.media.dlna

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class MediaServersTest {
  private val home = HomeUrl("192.168.1.20", 8200, "/rootDesc.xml")

  @Test
  fun `only plain http to a numbered address of a home network`() {
    assertEquals(HomeUrl("192.168.1.20", 8200, "/a%20b?x=1"), HomeUrl.parse("http://192.168.1.20:8200/a b?x=1"))
    assertEquals(HomeUrl("10.0.0.5", 80, "/"), HomeUrl.parse("http://10.0.0.5"))
    for (bad in listOf("https://192.168.1.20/", "http://8.8.8.8/", "http://127.0.0.1/", "http://nas.local/", "http://192.168.1.300/", "http://user@192.168.1.2/", "http://0300.168.1.2/", "file:///etc/hosts", "")) {
      assertNull(bad, HomeUrl.parse(bad))
    }
  }

  @Test
  fun `a server may only name itself`() {
    assertEquals("http://192.168.1.20:8200/ctl/ContentDir", home.resolve("/ctl/ContentDir").toString())
    assertEquals("http://192.168.1.20:9000/v/1.mp4", home.resolve("http://nas.local:9000/v/1.mp4").toString())
    assertEquals("http://192.168.1.20:9000/v/1.mp4", home.resolve("http://127.0.0.1:9000/v/1.mp4").toString())
    assertNull(home.resolve("http://192.168.1.1/reboot"))
    assertNull(home.resolve("https://192.168.1.20/a"))
    assertNull(home.resolve("rtsp://192.168.1.20/a"))
  }

  @Test
  fun `the description's address must be the answering server's`() {
    val answer = "HTTP/1.1 200 OK\r\nCACHE-CONTROL: max-age=1800\r\nLocation: http://192.168.1.20:8200/rootDesc.xml\r\nST: x\r\n\r\n"
    assertEquals(home, MediaServers.location(answer, "192.168.1.20"))
    assertNull(MediaServers.location(answer, "192.168.1.21"))
    assertNull(MediaServers.location("NOTIFY * HTTP/1.1\r\nLocation: http://192.168.1.20:8200/\r\n\r\n", "192.168.1.20"))
  }

  @Test
  fun `a description names the server and its folders' address`() {
    val xml = """<?xml version="1.0"?><root xmlns="urn:schemas-upnp-org:device-1-0"><device><friendlyName>Living room &amp; PC</friendlyName><UDN>uuid:1</UDN>
      <iconList><icon><url>/i.png</url></icon></iconList><serviceList>
      <service><serviceType>urn:schemas-upnp-org:service:ConnectionManager:1</serviceType><controlURL>/ctl/CM</controlURL></service>
      <service><serviceType>urn:schemas-upnp-org:service:ContentDirectory:2</serviceType><controlURL>ctl/CD</controlURL></service></serviceList></device></root>"""
    val server = MediaServers.describe(xml, home)!!
    assertEquals("Living room & PC", server.name)
    assertEquals("uuid:1", server.id)
    assertEquals("http://192.168.1.20:8200/ctl/CD", server.control.toString())
    assertEquals("urn:schemas-upnp-org:service:ContentDirectory:2", server.service)
    assertNull(MediaServers.describe("<root><device><friendlyName>TV</friendlyName></device></root>", home))
  }

  @Test
  fun `a folder lists its folders, videos and songs`() {
    val didl = """<DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/">
      <container id="64&amp;1" childCount="3"><dc:title>Films</dc:title></container>
      <item id="a"><dc:title>Trip &amp; sea</dc:title>
        <res protocolInfo="http-get:*:video/mpeg:DLNA.ORG_PN=X;DLNA.ORG_CI=1" size="999999999">http://192.168.1.20:8200/t/a.mpg</res>
        <res protocolInfo="http-get:*:video/mp4:DLNA.ORG_OP=01" size="5000" duration="0:01:02.500">http://192.168.1.20:8200/v/a.mp4</res></item>
      <item id="b"><dc:title>Song</dc:title><dc:creator>Someone</dc:creator><res protocolInfo="http-get:*:audio/mpeg:*">http://192.168.1.20:8200/v/b.mp3</res></item>
      <item id="c"><dc:title>Photo</dc:title><res protocolInfo="http-get:*:image/jpeg:*">http://192.168.1.20:8200/v/c.jpg</res></item>
      <item id="d"><dc:title>Elsewhere</dc:title><res protocolInfo="http-get:*:video/mp4:*">http://192.168.1.1/d.mp4</res></item></DIDL-Lite>"""
    val escaped = didl.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
    fun soap(total: Int) = """<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><u:BrowseResponse xmlns:u="urn:x"><Result>$escaped</Result><NumberReturned>5</NumberReturned><TotalMatches>$total</TotalMatches></u:BrowseResponse></s:Body></s:Envelope>"""
    val page = MediaServers.page(soap(9), home, 0)
    assertEquals(listOf("Films", "Trip & sea", "Song"), page.entries.map { it.title })
    assertEquals(listOf("64&1", "a", "b"), page.entries.map { it.id })
    assertNull(page.entries[0].url)
    val video = page.entries[1]
    assertEquals("http://192.168.1.20:8200/v/a.mp4", video.url)
    assertEquals(5000L, video.sizeBytes)
    assertEquals(62_500L, video.durationMs)
    assertEquals("Someone", page.entries[2].artist)
    assertEquals(5, page.next)
    assertNull(MediaServers.page(soap(5), home, 0).next)
    assertNull(MediaServers.page(soap(0), home, 0).next)
  }

  @Test
  fun `the question names the folder safely`() {
    val body = String(MediaServers.browseBody("urn:schemas-upnp-org:service:ContentDirectory:1", "64&<1>", 200))
    assertTrue(body.contains("<ObjectID>64&amp;&lt;1&gt;</ObjectID>"))
    assertTrue(body.contains("<StartingIndex>200</StartingIndex>"))
    assertFalse(body.contains("<1>"))
  }
}
